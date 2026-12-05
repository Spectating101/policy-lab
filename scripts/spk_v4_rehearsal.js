// Rehearse a pipeline bundle against an already-deployed SPK mint v4 stack (local or Hardhat fork only).
//
//   SPK_MANIFEST=deployments/spk_mint_v4.forked.json SPK_BUNDLE=/tmp/bundle.json \
//     npx hardhat run scripts/spk_v4_rehearsal.js --network forked
//
// Attaches to the contracts in SPK_MANIFEST, uses unlocked local signers, impersonates the timelock
// (fork-only) if needed to grant demo roles (SCHEME_ROLE for the certificate registry, REGISTRAR_ROLE
// if missing), runs runBundleOnStack, and writes rehearsal.json beside SPK_BUNDLE.
const fs = require("node:fs");
const path = require("node:path");
const { ethers, network } = require("hardhat");
const { runBundleOnStack } = require("./spk_pipeline_chain.js");

const REHEARSAL_NETWORKS = new Set(["hardhat", "localhost", "forked"]);

async function main() {
  if (!REHEARSAL_NETWORKS.has(network.name)) {
    throw new Error(`spk_v4_rehearsal runs on local/forked networks only (got ${network.name})`);
  }
  const manifestPath = process.env.SPK_MANIFEST;
  const bundlePath = process.env.SPK_BUNDLE;
  if (!manifestPath || !bundlePath) {
    throw new Error("set SPK_MANIFEST and SPK_BUNDLE");
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
  const { timelock: timelockAddress, token: tokenAddr, site_registry: sitesAddr, claim_registry: claimsAddr, mint_controller: controllerAddr, hour_pools: poolsAddr } = manifest.contracts || {};
  if (!timelockAddress || !tokenAddr || !sitesAddr || !claimsAddr || !controllerAddr || !poolsAddr) {
    throw new Error("manifest.contracts is missing one or more required addresses");
  }

  const token = await ethers.getContractAt("SpkToken", tokenAddr);
  const sites = await ethers.getContractAt("SiteRegistry", sitesAddr);
  const claims = await ethers.getContractAt("EnergyClaimRegistry", claimsAddr);
  const controller = await ethers.getContractAt("MintController", controllerAddr);
  const pools = await ethers.getContractAt("SpkHourPools", poolsAddr);

  const signers = await ethers.getSigners();
  const byAddr = new Map(signers.map((s) => [s.address.toLowerCase(), s]));
  const attestors = (manifest.config?.attestors ?? [])
    .map((addr) => byAddr.get(addr.toLowerCase()))
    .filter(Boolean);
  const threshold = Number(manifest.config?.threshold ?? 2);
  if (attestors.length < threshold) {
    throw new Error(`need at least ${threshold} unlocked local attestor signers matching manifest.config.attestors`);
  }

  const registrar = byAddr.get(manifest.config?.registrar?.toLowerCase())
    || byAddr.get(manifest.deployer?.toLowerCase())
    || signers[0];
  const reserved = new Set([registrar.address.toLowerCase(), ...attestors.map((a) => a.address.toLowerCase())]);
  const available = signers.filter((s) => !reserved.has(s.address.toLowerCase()));
  const [buyer, retailer, certificateRegistry, ...owners] = available;
  if (!buyer || !retailer || !certificateRegistry) {
    throw new Error("not enough unlocked local accounts for buyer, retailer and certificateRegistry");
  }

  // Fork-only: impersonate the timelock to grant roles the demo needs (SCHEME_ROLE for
  // certificateRegistry, and REGISTRAR_ROLE if the chosen registrar does not already hold it).
  const schemeRole = await claims.SCHEME_ROLE();
  const registrarRole = await sites.REGISTRAR_ROLE();
  const needsScheme = !(await claims.hasRole(schemeRole, certificateRegistry.address));
  const needsRegistrar = !(await sites.hasRole(registrarRole, registrar.address));
  if (needsScheme || needsRegistrar) {
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [timelockAddress] });
    try {
      await network.provider.request({
        method: "hardhat_setBalance",
        params: [timelockAddress, ethers.toBeHex(ethers.parseEther("1"))],
      });
      const timelockSigner = await ethers.getSigner(timelockAddress);
      if (needsScheme) {
        await (await claims.connect(timelockSigner).grantRole(schemeRole, certificateRegistry.address)).wait();
      }
      if (needsRegistrar) {
        await (await sites.connect(timelockSigner).grantRole(registrarRole, registrar.address)).wait();
      }
    } finally {
      await network.provider.request({ method: "hardhat_stopImpersonatingAccount", params: [timelockAddress] });
    }
  }

  const result = await runBundleOnStack({
    ethers,
    stack: { token, sites, claims, controller, pools },
    roles: { admin: registrar, registrar, attestors, buyer, retailer, certificateRegistry, owners },
    bundle,
    networkName: network.name,
  });

  const feeData = await ethers.provider.getFeeData();
  const gasPriceWei = feeData.gasPrice ?? 0n;
  const totalGas = BigInt(result.gas_used.total);
  const totalCostWei = totalGas * gasPriceWei;
  const { chainId } = await ethers.provider.getNetwork();

  const rehearsal = {
    schema: "policylab.spk_v4_rehearsal.v1",
    network: network.name,
    chain_id: chainId.toString(),
    contracts: {
      timelock: timelockAddress,
      ...result.contracts,
    },
    gas_used: result.gas_used,
    total_gas: result.gas_used.total,
    gas_price_wei: gasPriceWei.toString(),
    total_cost_wei: totalCostWei.toString(),
    total_cost_eth: ethers.formatEther(totalCostWei),
    coverage_matched_bundle: Boolean(result.retirement?.pools_match_bundle),
    minted_spk_total: result.minted_spk_total,
    admitted_spk_total: result.admitted_spk_total,
    total_supply_after: result.total_supply_after,
    guards: result.guards,
    holdback: result.holdback,
    retirement: result.retirement,
    redemption: result.redemption,
  };

  const out = path.join(path.dirname(bundlePath), "rehearsal.json");
  fs.writeFileSync(out, `${JSON.stringify(rehearsal, null, 2)}\n`);
  console.log(JSON.stringify({
    network: rehearsal.network,
    chain_id: rehearsal.chain_id,
    contracts: rehearsal.contracts,
    total_gas: rehearsal.total_gas,
    total_cost_eth: rehearsal.total_cost_eth,
    coverage_matched_bundle: rehearsal.coverage_matched_bundle,
    written: out,
  }, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
