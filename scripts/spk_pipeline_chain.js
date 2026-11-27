// Mint and retire a pipeline bundle (every site it minted) on the SPK mint v4 contracts, on the local Hardhat network.
//
//   SPK_BUNDLE=out/bundle.json npx hardhat run scripts/spk_pipeline_chain.js
//
// Deploys the stack (token, site registry, claim registry, mint controller with a 2-of-2 attestor
// threshold), registers each minting site with its own owner account, has both attestors sign each
// site's MintPermit, mints, and checks that the chain minted no more than each issuance decision admitted. It then shows the guards:
// a replayed permit, an overlapping claim and a single signature are refused. Finally the compute
// buyer burns the SPK the bundle retired. The result is written beside the bundle as chain.json.
// Local Hardhat only: no network or keys are used.
const fs = require("node:fs");
const path = require("node:path");
const { ethers, network } = require("hardhat");
const { deployMintStack, deployHourPools, signPermitBy, signPoolsBy, hourIndexOf, POOL_PERMIT_TYPES, RETIRE_PERMIT_TYPES, SHIFT_PERMIT_TYPES } = require("./lib/spk_mint_v4.js");

const UNIT = 10n ** 18n;

async function refused(promise, expected) {
  try { await (await promise).wait?.(); } catch (error) {
    const message = String(error.shortMessage || error.message);
    if (!message.includes(expected)) throw new Error(`expected ${expected}, got: ${message}`);
    return expected;
  }
  throw new Error(`expected ${expected}, but the call succeeded`);
}

async function main() {
  if (network.name !== "hardhat") throw new Error("spk_pipeline_chain runs on the local hardhat network only");
  const file = process.env.SPK_BUNDLE;
  if (!file) throw new Error("set SPK_BUNDLE to a pipeline bundle.json");
  const bundle = JSON.parse(fs.readFileSync(file, "utf8"));
  if (bundle.schema !== "policylab.spk_pipeline_bundle.v2") throw new Error("not a v2 pipeline bundle");
  const minting = bundle.sites.filter((s) => s.permit);
  if (!minting.length) throw new Error("the bundle minted nothing, so there is nothing to put on chain");

  const signers = await ethers.getSigners();
  const [admin, treasury, attestorA, attestorB, buyer, retailer, certificateRegistry] = signers;
  const owners = signers.slice(7);
  if (owners.length < minting.length) throw new Error(`need ${minting.length} site-owner accounts, have ${owners.length}`);
  const { token, sites, claims, controller } = await deployMintStack(ethers, { admin, treasury, attestors: [attestorA, attestorB], threshold: 2 });
  const pools = await deployHourPools(ethers, { token, controller });
  // A certificate registry (T-REC, I-REC) records the green claims it holds.
  await (await claims.connect(admin).grantRole(await claims.SCHEME_ROLE(), certificateRegistry.address)).wait();
  let certificates = 0;
  const now = (await ethers.provider.getBlock("latest")).timestamp;

  const mints = [];
  let mintedTotal = 0n;
  for (const [i, site] of minting.entries()) {
    const owner = owners[i];
    const p = site.permit;
    if (!site.site.capacity_w || site.site.commissioned_day == null) throw new Error(`${site.site_id}: no capacity or commissioning day`);
    await (await sites.connect(admin).registerSite(p.siteId, owner.address, site.site.capacity_w, site.site.commissioned_day, Math.max(2, p.evidenceLevel), p.siteKey,
      ethers.id(`site:${site.site_key}`))).wait();
    // Certificates already declared on this energy (a T-REC) go on chain first, in the attribute layer.
    for (const c of site.issuance.evidence.facts.existing_claims.filter((x) => x.layer === "attribute")) {
      const day = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
      await (await claims.connect(certificateRegistry).recordLayeredClaim(p.siteKey, day(c.start_day), day(c.end_day), { generation: 1, export: 2, self_consumption: 4 }[c.basis],
        await claims.LAYER_ATTRIBUTE(), false, ethers.id(`certificate:${c.scheme}:${c.reference ?? ""}`))).wait();
      certificates += 1;
    }
    const permit = { siteId: p.siteId, startDay: p.startDay, endDay: p.endDay, basis: p.basis, energyWh: p.energyWh,
      evidenceLevel: p.evidenceLevel, readinessId: p.readinessId, policyVersion: p.policyVersion,
      recipient: owner.address, deadline: now + 3600, nonce: p.nonce };
    const quote = await controller.quote(permit.energyWh, permit.evidenceLevel);
    if (quote !== BigInt(p.expected_chain_units)) throw new Error(`${site.site_id}: chain quote ${quote} differs from the bundle's ${p.expected_chain_units}`);
    const signatures = await signPermitBy(controller, permit, [attestorA, attestorB]);
    const receipt = await (await controller.mint(permit, signatures)).wait();
    const minted = await token.balanceOf(owner.address);
    const admittedUnits = BigInt(site.minted_spk) * UNIT;
    if (minted > admittedUnits) throw new Error(`${site.site_id}: chain minted ${minted}, more than the admitted ${admittedUnits}`);
    mintedTotal += minted;
    // Record this mint's hourly backing in SpkHourPools.
    const poolPermit = { readinessId: p.readinessId, hourIndexes: site.pools.map((x) => hourIndexOf(x.period)), backedWh: site.pools.map((x) => x.backed_wh), deadline: now + 3600 };
    await (await pools.recordPools(poolPermit, await signPoolsBy(pools, POOL_PERMIT_TYPES, poolPermit, [attestorA, attestorB]))).wait();
    mints.push({ site_id: site.site_id, evidence_level: p.evidenceLevel, permit_energy_wh: p.energyWh, admitted_spk: site.minted_spk,
      minted_spk: ethers.formatUnits(minted, 18), within_decision: true, tx: receipt.hash, permit, signatures, owner });
  }

  // The contract's own guards, shown on the first permit.
  const first = mints[0];
  const again = { ...first.permit, nonce: ethers.id("second claim on the same energy") };
  const lone = { ...first.permit, nonce: ethers.id("one signer") };
  const guards = {
    replayed_permit: await refused(controller.mint(first.permit, first.signatures), "NonceUsed"),
    overlapping_claim: await refused(controller.mint(again, await signPermitBy(controller, again, [attestorA, attestorB])), "ClaimOverlap"),
    single_signature: await refused(controller.mint(lone, await signPermitBy(controller, lone, [attestorA])), "NotEnoughSignatures"),
  };

  // The compute buyer acquires the SPK the bundle retired, from the sites in order, and burns it.
  let toRetire = BigInt(bundle.balance.retired_spk) * UNIT;
  for (const mint of mints) {
    if (!toRetire) break;
    const take = (await token.balanceOf(mint.owner.address)) < toRetire ? await token.balanceOf(mint.owner.address) : toRetire;
    await (await token.connect(mint.owner).transfer(buyer.address, take)).wait();
    toRetire -= take;
  }
  if (toRetire) throw new Error("the sites hold less SPK than the bundle retired");
  // Battery shifts move backing in time on chain, exactly as the bundle did.
  for (const unit of (bundle.storage ?? []).filter((x) => x.shifted_wh > 0)) {
    const flows = unit.assessment.evidence.facts.storage.flows;
    const sp = { shiftId: ethers.id(`storage:${unit.storage_id}`),
      fromHours: flows.filter((f) => f.charge_wh > 0).map((f) => hourIndexOf(f.hour)), chargeWh: flows.filter((f) => f.charge_wh > 0).map((f) => f.charge_wh),
      toHours: flows.filter((f) => f.discharge_wh > 0).map((f) => hourIndexOf(f.hour)), dischargeWh: flows.filter((f) => f.discharge_wh > 0).map((f) => f.discharge_wh),
      roundTripPpm: unit.assessment.evidence.facts.storage.round_trip_ppm, deadline: now + 3600 };
    await (await pools.shiftBacking(sp, await signPoolsBy(pools, SHIFT_PERMIT_TYPES, sp, [attestorA, attestorB]))).wait();
  }
  // Each retirement burns the buyer's SPK against the same hour pools on chain, with the bundle's draws.
  const retired = BigInt(bundle.balance.retired_spk) * UNIT;
  await (await token.connect(buyer).approve(await pools.getAddress(), retired)).wait();
  const retireTxs = [];
  const matching = { hourly: 0, daily: 1, annual: 2 }[bundle.matching];
  for (const r of bundle.retirements.filter((x) => x.burned_spk > 0)) {
    if (matching === undefined) throw new Error(`unknown matching ${bundle.matching}`);
    const rp = { recordId: ethers.id(r.record_id), recordHour: hourIndexOf(r.hour), energyWh: r.energy_wh, matching,
      hourIndexes: r.draws.map((d) => hourIndexOf(d.period)), drawWh: r.draws.map((d) => d.wh), retiree: buyer.address, deadline: now + 3600 };
    retireTxs.push((await (await pools.connect(buyer).retire(rp, await signPoolsBy(pools, RETIRE_PERMIT_TYPES, rp, [attestorA, attestorB]))).wait()).hash);
  }
  for (const pool of bundle.pools_after.filter((p) => p.covered_wh > 0)) {
    const onChain = await pools.coveredWh(hourIndexOf(pool.period));
    if (onChain !== BigInt(pool.covered_wh)) throw new Error(`hour ${pool.period}: chain covers ${onChain} Wh, bundle ${pool.covered_wh}`);
  }
  const burnTx = retireTxs.length ? { hash: retireTxs.at(-1) } : null;

  // Holders hand the redeemed SPK to the retailer, which burns it and delivers the kWh off chain.
  let toRedeem = BigInt(bundle.balance.redeemed_spk ?? 0) * UNIT;
  for (const mint of mints) {
    if (!toRedeem) break;
    const have = await token.balanceOf(mint.owner.address);
    const take = have < toRedeem ? have : toRedeem;
    if (take) await (await token.connect(mint.owner).transfer(retailer.address, take)).wait();
    toRedeem -= take;
  }
  if (toRedeem) throw new Error("the sites hold less SPK than the bundle redeemed");
  const redeemed = BigInt(bundle.balance.redeemed_spk ?? 0) * UNIT;
  const redeemTx = redeemed ? await (await token.connect(retailer).burn(redeemed)).wait() : null;

  const result = {
    schema: "policylab.spk_pipeline_chain.v2",
    network: "hardhat (local, in-process)",
    contracts: { token: await token.getAddress(), sites: await sites.getAddress(), claims: await claims.getAddress(), controller: await controller.getAddress(), hour_pools: await pools.getAddress() },
    mints: mints.map(({ permit, signatures, owner, ...rest }) => ({ ...rest, owner: owner.address })),
    minted_spk_total: ethers.formatUnits(mintedTotal, 18),
    admitted_spk_total: bundle.balance.minted_spk,
    guards,
    certificates_recorded: certificates,
    retirement: { burned_spk: ethers.formatUnits(retired, 18), retire_txs: retireTxs.length, pools_match_bundle: true },
    redemption: { burned_spk: ethers.formatUnits(redeemed, 18), tx: redeemTx ? redeemTx.hash : null },
    total_supply_after: ethers.formatUnits(await token.totalSupply(), 18),
  };
  const out = path.join(path.dirname(file), "chain.json");
  fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ ...result, mints: result.mints.map((m) => `${m.site_id}: level ${m.evidence_level}, ${m.minted_spk} SPK for ${m.admitted_spk} admitted`), written: out }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
