// SPK mint gated by Policy Lab claim readiness.
//
//   SPK_GATE_CSV=examples/readiness/fictional-rooftop-2026-03-01.csv \
//   SPK_GATE_REQUEST=examples/readiness/request-self-use-ready.json \
//   npx hardhat run scripts/spk_v1_gated_mint.js
//
// Default (in-process "hardhat" network): deploys a fresh local SPK stack with
// synthetic roles and a MockUSDC reserve, runs the gate, and mints only on PASS.
// Proof and ledger go to dist/research/spk-gated/ (ignored by git).
//
// Any other network uses state/runtime/spk_v1.json and the ledger in
// state/runtime/spk_v1_gated_mints.jsonl, and refuses to run unless
// SPK_GATED_ALLOW_LIVE=1 is set: a live mint is an owner decision.
//
// SPK_GATED_TOKEN=reference-v2 (local only; `npm run spk:v2:gated:mint`) mints on the
// policy-bound reference token instead: two different signer keys, no unsigned mint
// path, and the readiness ID registered on chain as the decision for the claim.
const hre = require("hardhat");
const fs = require("node:fs");
const path = require("node:path");
const { mintGatedOnSpk } = require("./lib/spk_v1_attested_mint");
const { deployPolicyBoundStack, mintGatedOnPolicyBound } = require("./lib/spk_v2_gated_mint");

const { ethers } = hre;
const ROOT = path.resolve(__dirname, "..");
const LOCAL = hre.network.name === "hardhat";
const V2 = process.env.SPK_GATED_TOKEN === "reference-v2";

function readLedger(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

async function deployLocalStack() {
  const [owner, minter, oracle, recipient] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const treasury = await (await ethers.getContractFactory("ProtocolTreasury")).deploy(usdc.target);
  const spk = await (await ethers.getContractFactory("SolarPunkCoin")).deploy(usdc.target);
  await spk.setTreasury(treasury.target);
  await usdc.mint(owner.address, ethers.parseUnits("1000000", 6));
  await usdc.approve(spk.target, ethers.parseUnits("1000000", 6));
  await spk.depositReserve(ethers.parseUnits("1000000", 6));
  await spk.grantRole(await spk.MINTER_ROLE(), minter.address);
  await spk.grantRole(await spk.ORACLE_ROLE(), oracle.address);
  await spk.connect(oracle).updateOraclePriceAndAdjust(ethers.parseEther("1"));
  return { spk, minter, oracle, recipient: recipient.address };
}

async function mintLocalV2(gated) {
  const [admin, claimIssuer, registrar, policySigner, meterSigner, executor, recipient, treasury, stability] = await ethers.getSigners();
  const stack = await deployPolicyBoundStack({ admin, claimIssuer, registrar, policySigner, meterSigner, executor, treasury, stability });
  return mintGatedOnPolicyBound(stack, gated, { claimIssuer, registrar, policySigner, meterSigner, executor, recipient: recipient.address });
}

async function liveStack() {
  if (process.env.SPK_GATED_ALLOW_LIVE !== "1") {
    throw new Error(`Refusing to mint on live network "${hre.network.name}" without SPK_GATED_ALLOW_LIVE=1.`);
  }
  const { readRuntime, getSignerFor } = require("./lib/spk_v1_runtime");
  const runtime = readRuntime();
  if (!runtime?.contracts?.solar_punk_coin) throw new Error("Missing state/runtime/spk_v1.json");
  const [deployer] = await ethers.getSigners();
  return {
    spk: await ethers.getContractAt("SolarPunkCoin", runtime.contracts.solar_punk_coin),
    minter: await getSignerFor(ethers, runtime.roles?.minter || deployer.address),
    oracle: await getSignerFor(ethers, runtime.roles?.oracle || deployer.address),
    recipient: process.env.SPK_MINT_RECIPIENT || deployer.address,
  };
}

async function main() {
  const csvPath = process.env.SPK_GATE_CSV;
  const requestPath = process.env.SPK_GATE_REQUEST;
  if (!csvPath || !requestPath) throw new Error("Set SPK_GATE_CSV and SPK_GATE_REQUEST (see the header of this script).");
  if (V2 && !LOCAL) throw new Error("SPK_GATED_TOKEN=reference-v2 is local only: the reference token is not deployed on any network.");
  const outDir = LOCAL ? path.join(ROOT, "dist", "research", "spk-gated") : path.join(ROOT, "state", "runtime");
  const ledgerFile = path.join(outDir, LOCAL ? "ledger.jsonl" : "spk_v1_gated_mints.jsonl");
  const ledger = readLedger(ledgerFile);

  const gate = await import("./lib/spk_readiness_gate.mjs");
  const { renderClaimReadinessMarkdown } = await import("../packages/constraint-core/src/index.js");
  const gated = await gate.prepareGatedMint({
    csvText: fs.readFileSync(csvPath, "utf8"),
    request: JSON.parse(fs.readFileSync(requestPath, "utf8")),
    ledger,
  });
  console.log(renderClaimReadinessMarkdown(gated.readiness));
  if (!gated.allowed) {
    console.log(`\nNo mint: ${gated.reason}.`);
    process.exitCode = 2;
    return;
  }

  let receipt;
  if (V2) receipt = await mintLocalV2(gated);
  else {
    const stack = LOCAL ? await deployLocalStack() : await liveStack();
    receipt = await mintGatedOnSpk(stack.spk, gated, stack);
  }
  receipt.network = hre.network.name;
  const entry = gate.gatedMintLedgerEntry(gated, receipt);

  fs.mkdirSync(outDir, { recursive: true });
  fs.appendFileSync(ledgerFile, `${JSON.stringify(entry)}\n`);
  const proofFile = path.join(outDir, `spk_gated_mint_${receipt.tx_hash.slice(2, 14)}.json`);
  fs.writeFileSync(proofFile, `${JSON.stringify({ receipt, readiness: gated.readiness, source_payload: gated.source_payload }, null, 2)}\n`);
  if (V2) console.log(`\nOn-chain decision for claim ${receipt.claim_id}: readiness ${receipt.decision_id} (signed by policy ${receipt.signers.policy} and meter ${receipt.signers.meter}).`);
  console.log(`\nMinted ${receipt.minted_spk} ${V2 ? "SPK-REF" : "SPK"} for ${receipt.surplus_kwh} kWh on ${receipt.network} (tx ${receipt.tx_hash}).`);
  console.log(`Proof: ${path.relative(ROOT, proofFile)}\nLedger: ${path.relative(ROOT, ledgerFile)}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
