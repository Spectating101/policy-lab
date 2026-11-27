// Deploy the SPK sale module: the "new game" switch for distribution.
//
//   npx hardhat run scripts/deploy_spk_sale.js --network <name>
//
// Production networks require deploy/LEGAL_SIGNOFF.json (see docs/protocol/SPK_LEGAL_SIGNOFF_TEMPLATE.md):
// counsel, jurisdictions, opinion reference, owner approval, an expiry, and the chain IDs it covers. Without it,
// or if it is expired, does not cover this chain, or lacks owner approval, the script refuses to deploy.
// Test networks deploy as a rehearsal only with SPK_SALE_REHEARSAL=yes.
//
// Environment: SPK_TOKEN, SPK_PAYMENT_TOKEN, SPK_PRICE_PER_SPK (payment base units per whole SPK),
// SPK_SALE_START, SPK_SALE_END (unix seconds), SPK_PER_BUYER_CAP_SPK, SPK_SALE_ADMIN, SPK_SALE_SELLER,
// SPK_SALE_ALLOWLISTER, SPK_SALE_PAUSER.
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

const TEST_CHAINS = new Set([1337n, 31337n, 11155111n, 84532n, 11155420n, 421614n, 80002n, 17000n]);
const SIGNOFF_PATH = path.join(__dirname, "..", "deploy", "LEGAL_SIGNOFF.json");
const REQUIRED = ["counsel", "jurisdictions", "opinion_reference", "signed_on", "expires_on", "chain_ids", "approved_by_owner", "scope"];

/** Returns null when deployment may proceed, or the reason it may not. */
function checkSignoff(chainId, { signoffPath = SIGNOFF_PATH, now = new Date(), rehearsal = false } = {}) {
  if (TEST_CHAINS.has(BigInt(chainId))) {
    return rehearsal ? null : "test network: set SPK_SALE_REHEARSAL=yes to deploy a rehearsal sale";
  }
  if (!fs.existsSync(signoffPath)) return `no legal sign-off at ${signoffPath}`;
  let signoff;
  try {
    signoff = JSON.parse(fs.readFileSync(signoffPath, "utf8"));
  } catch {
    return "the legal sign-off file is not valid JSON";
  }
  const missing = REQUIRED.filter((key) => signoff[key] === undefined || signoff[key] === "" || (Array.isArray(signoff[key]) && !signoff[key].length));
  if (missing.length) return `the legal sign-off is missing: ${missing.join(", ")}`;
  if (signoff.approved_by_owner !== true) return "the owner has not approved this sale in the sign-off";
  if (signoff.scope !== "SPK distribution") return 'the sign-off scope must be exactly "SPK distribution"';
  if (!(Date.parse(signoff.expires_on) > now.getTime())) return `the legal sign-off expired on ${signoff.expires_on}`;
  if (!signoff.chain_ids.map(String).includes(String(chainId))) return `the legal sign-off does not cover chain ${chainId}`;
  return null;
}

async function main() {
  const { ethers, network } = hre;
  const { chainId } = await ethers.provider.getNetwork();
  const refusal = checkSignoff(chainId, { rehearsal: process.env.SPK_SALE_REHEARSAL === "yes" });
  if (refusal) throw new Error(`sale deployment refused: ${refusal}`);
  const [deployer] = await ethers.getSigners();
  const env = (key) => {
    if (!process.env[key]) throw new Error(`${key} is required`);
    return process.env[key];
  };
  const admin = env("SPK_SALE_ADMIN");
  const sale = await (await ethers.getContractFactory("SpkSaleModule")).connect(deployer).deploy(
    deployer.address,
    env("SPK_TOKEN"),
    env("SPK_PAYMENT_TOKEN"),
    BigInt(env("SPK_PRICE_PER_SPK")),
    BigInt(env("SPK_SALE_START")),
    BigInt(env("SPK_SALE_END")),
    ethers.parseEther(env("SPK_PER_BUYER_CAP_SPK")),
  );
  await (await sale.grantRole(await sale.SELLER_ROLE(), env("SPK_SALE_SELLER"))).wait();
  await (await sale.grantRole(await sale.ALLOWLIST_ROLE(), env("SPK_SALE_ALLOWLISTER"))).wait();
  await (await sale.grantRole(await sale.PAUSER_ROLE(), env("SPK_SALE_PAUSER"))).wait();
  await (await sale.grantRole(ethers.ZeroHash, admin)).wait();
  if (admin.toLowerCase() !== deployer.address.toLowerCase()) await (await sale.renounceRole(ethers.ZeroHash, deployer.address)).wait();
  console.log(`SpkSaleModule on ${network.name} (chain ${chainId}): ${await sale.getAddress()}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { checkSignoff };
