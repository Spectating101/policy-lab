// Deploy the SPK mint v4 stack with production governance.
//
//   npx hardhat run scripts/deploy_spk_mint_v4.js --network <name>
//
// Configuration (environment):
//   SPK_GUARDIAN            address that may pause minting (a multisig in production)
//   SPK_PROPOSERS           comma-separated addresses allowed to propose timelocked changes (a multisig)
//   SPK_ATTESTORS           comma-separated attestor addresses (independent operators)
//   SPK_THRESHOLD           signatures required per permit (default 2)
//   SPK_REGISTRAR           address that registers sites
//   SPK_TREASURY            fee recipient (default: the timelock)
//   SPK_TIMELOCK_DELAY      seconds before a proposed change can execute (default 172800, two days)
//   SPK_EPOCH_CAP_SPK       SPK per day the whole system may mint (default 10000)
//   SPK_ALLOW_PRODUCTION    must be "yes" for any chain that is not a local or known test network
//
// After this script the deployer holds no role. Every parameter, attestor and role change goes through the
// timelock; the guardian can only pause. No sale or distribution contract is deployed here.
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

const TEST_CHAINS = new Set([1337n, 31337n, 11155111n, 84532n, 11155420n, 421614n, 80002n, 17000n]);
const list = (value) => (value || "").split(",").map((s) => s.trim()).filter(Boolean);

async function deploySpkMintV4(ethers, deployer, config) {
  const { guardian, proposers, attestors, threshold, registrar, timelockDelay, epochMintCap } = config;
  if (!guardian || !proposers.length || !attestors.length || !registrar) throw new Error("guardian, proposers, attestors and registrar are required");
  if (threshold < 1 || threshold > attestors.length) throw new Error("threshold must be between 1 and the number of attestors");
  if (threshold < 2 && config.production) throw new Error("production needs at least two independent attestor signatures");

  // The timelock: proposers schedule, anyone may execute after the delay, no admin.
  const Timelock = await ethers.getContractFactory("SpkTimelock");
  const timelock = await Timelock.connect(deployer).deploy(timelockDelay, proposers, [ethers.ZeroAddress], ethers.ZeroAddress);
  const timelockAddress = await timelock.getAddress();
  const treasury = config.treasury || timelockAddress;

  const token = await (await ethers.getContractFactory("SpkToken")).connect(deployer).deploy(deployer.address);
  const sites = await (await ethers.getContractFactory("SiteRegistry")).connect(deployer).deploy(deployer.address);
  const claims = await (await ethers.getContractFactory("EnergyClaimRegistry")).connect(deployer).deploy(deployer.address);
  const controller = await (await ethers.getContractFactory("MintController")).connect(deployer).deploy(
    deployer.address, await token.getAddress(), await sites.getAddress(), await claims.getAddress(), treasury, 1, 86_400, epochMintCap,
  );

  // Wiring.
  await (await token.grantRole(await token.MINTER_ROLE(), await controller.getAddress())).wait();
  await (await claims.grantRole(await claims.SCHEME_ROLE(), await controller.getAddress())).wait();
  await (await sites.grantRole(await sites.REGISTRAR_ROLE(), registrar)).wait();
  await (await sites.grantRole(await sites.REVOKER_ROLE(), guardian)).wait();
  await (await controller.grantRole(await controller.PAUSER_ROLE(), guardian)).wait();
  for (const attestor of attestors) await (await controller.grantRole(await controller.ATTESTOR_ROLE(), attestor)).wait();
  if (threshold > 1) await (await controller.setThreshold(threshold)).wait();

  // Hand every admin and parameter power to the timelock, then the deployer renounces its own.
  const ADMIN = ethers.ZeroHash;
  for (const contract of [token, sites, claims, controller]) await (await contract.grantRole(ADMIN, timelockAddress)).wait();
  await (await controller.grantRole(await controller.PARAMETER_ROLE(), timelockAddress)).wait();
  await (await controller.renounceRole(await controller.PARAMETER_ROLE(), deployer.address)).wait();
  for (const contract of [token, sites, claims, controller]) await (await contract.renounceRole(ADMIN, deployer.address)).wait();

  return { timelock, token, sites, claims, controller, treasury };
}

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const production = !TEST_CHAINS.has(chainId);
  if (production && process.env.SPK_ALLOW_PRODUCTION !== "yes") {
    throw new Error(`chain ${chainId} is not a known test network; set SPK_ALLOW_PRODUCTION=yes only after the owner decides to deploy to production`);
  }
  const config = {
    production,
    guardian: process.env.SPK_GUARDIAN,
    proposers: list(process.env.SPK_PROPOSERS),
    attestors: list(process.env.SPK_ATTESTORS),
    threshold: Number(process.env.SPK_THRESHOLD || 2),
    registrar: process.env.SPK_REGISTRAR,
    treasury: process.env.SPK_TREASURY || null,
    timelockDelay: Number(process.env.SPK_TIMELOCK_DELAY || 172_800),
    epochMintCap: ethers.parseEther(process.env.SPK_EPOCH_CAP_SPK || "10000"),
  };
  const deployed = await deploySpkMintV4(ethers, deployer, config);
  const manifest = {
    schema: "policylab.spk_mint_v4_deployment.v1",
    network: network.name,
    chain_id: chainId.toString(),
    deployed_at: new Date().toISOString(),
    deployer: deployer.address,
    deployer_retains_roles: false,
    contracts: {
      timelock: await deployed.timelock.getAddress(),
      token: await deployed.token.getAddress(),
      site_registry: await deployed.sites.getAddress(),
      claim_registry: await deployed.claims.getAddress(),
      mint_controller: await deployed.controller.getAddress(),
    },
    treasury: deployed.treasury,
    config: { ...config, epochMintCap: config.epochMintCap.toString() },
  };
  const out = path.join(__dirname, "..", "deployments", `spk_mint_v4.${network.name}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify(manifest.contracts, null, 2));
  console.log(`manifest: ${out}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { deploySpkMintV4 };
