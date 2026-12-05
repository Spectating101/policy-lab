// Deploy the SPK mint v4 stack with production governance.
//
//   npx hardhat run scripts/deploy_spk_mint_v4.js --network <name>
//
// Configuration (environment):
//   SPK_GUARDIAN            address that may pause minting (a multisig in production)
//   SPK_PROPOSERS           comma-separated addresses allowed to propose timelocked changes (a multisig)
//   SPK_ATTESTORS           comma-separated attestor addresses (owner-generated and held; never generated here)
//   SPK_THRESHOLD           signatures required per permit (default 2)
//   SPK_REGISTRAR           address that registers sites
//   SPK_TREASURY            fee recipient (default: the timelock)
//   SPK_TIMELOCK_DELAY      seconds before a proposed change can execute (default 172800, two days)
//   SPK_EPOCH_CAP_SPK       SPK per day the whole system may mint (default 10000)
//   SPK_DEMO_MODE           "yes" on test chains only: keep deployer as an extra registrar (attestors still come only from SPK_ATTESTORS)
//   SPK_ALLOW_PRODUCTION    must be "yes" for any chain that is not a local or known test network
//
// After this script the deployer holds no role (except REGISTRAR_ROLE when SPK_DEMO_MODE=yes on a test
// chain). Every parameter, attestor and role change goes through the timelock; the guardian can only
// pause. Attestor keys are generated and held by the owner; this script never generates or derives keys.
// No sale or distribution contract is deployed here.
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

const TEST_CHAINS = new Set([1337n, 31337n, 11155111n, 84532n, 11155420n, 421614n, 80002n, 17000n]);
const list = (value) => (value || "").split(",").map((s) => s.trim()).filter(Boolean);

async function deploySpkMintV4(ethers, deployer, config) {
  const { guardian, proposers, attestors, threshold, registrar, timelockDelay, epochMintCap, demoMode = false } = config;
  if (demoMode && config.production) throw new Error("SPK_DEMO_MODE=yes is only allowed on test chains");
  if (!guardian || !proposers.length || !attestors.length || !registrar) throw new Error("guardian, proposers, attestors and registrar are required");
  if (threshold < 1 || threshold > attestors.length) throw new Error("threshold must be between 1 and the number of attestors");
  if (threshold < 2 && config.production) throw new Error("production needs at least two independent attestor signatures");

  const gasUsed = {};
  let totalGas = 0n;
  let lastGasPrice = 0n;
  const track = async (step, txPromise) => {
    const tx = await txPromise;
    const receipt = await tx.wait();
    gasUsed[step] = receipt.gasUsed.toString();
    totalGas += receipt.gasUsed;
    if (receipt.gasPrice != null) lastGasPrice = receipt.gasPrice;
    return receipt;
  };
  const deployContract = async (step, name, ...args) => {
    const factory = await ethers.getContractFactory(name);
    const contract = await factory.connect(deployer).deploy(...args);
    await track(step, contract.deploymentTransaction());
    return contract;
  };

  // The timelock: proposers schedule, anyone may execute after the delay, no admin.
  const timelock = await deployContract("deploy_timelock", "SpkTimelock", timelockDelay, proposers, [ethers.ZeroAddress], ethers.ZeroAddress);
  const timelockAddress = await timelock.getAddress();
  const treasury = config.treasury || timelockAddress;

  const token = await deployContract("deploy_token", "SpkToken", deployer.address);
  const sites = await deployContract("deploy_site_registry", "SiteRegistry", deployer.address);
  const claims = await deployContract("deploy_claim_registry", "EnergyClaimRegistry", deployer.address);
  const controller = await deployContract(
    "deploy_mint_controller",
    "MintController",
    deployer.address,
    await token.getAddress(),
    await sites.getAddress(),
    await claims.getAddress(),
    treasury,
    1,
    86_400,
    epochMintCap,
  );
  const hourPools = await deployContract("deploy_hour_pools", "SpkHourPools", await token.getAddress(), await controller.getAddress());

  // Wiring.
  await track("grant_minter_role", token.grantRole(await token.MINTER_ROLE(), await controller.getAddress()));
  await track("grant_scheme_role", claims.grantRole(await claims.SCHEME_ROLE(), await controller.getAddress()));
  await track("grant_registrar_role", sites.grantRole(await sites.REGISTRAR_ROLE(), registrar));
  if (demoMode && deployer.address.toLowerCase() !== registrar.toLowerCase()) {
    await track("grant_demo_registrar_role", sites.grantRole(await sites.REGISTRAR_ROLE(), deployer.address));
  }
  await track("grant_revoker_role", sites.grantRole(await sites.REVOKER_ROLE(), guardian));
  await track("grant_pauser_role", controller.grantRole(await controller.PAUSER_ROLE(), guardian));
  for (const [i, attestor] of attestors.entries()) {
    await track(`grant_attestor_${i}`, controller.grantRole(await controller.ATTESTOR_ROLE(), attestor));
  }
  if (threshold > 1) await track("set_threshold", controller.setThreshold(threshold));

  // Hand every admin and parameter power to the timelock, then the deployer renounces its own.
  const ADMIN = ethers.ZeroHash;
  const adminTargets = [
    ["token", token],
    ["site_registry", sites],
    ["claim_registry", claims],
    ["mint_controller", controller],
  ];
  for (const [name, contract] of adminTargets) await track(`grant_admin_${name}`, contract.grantRole(ADMIN, timelockAddress));
  await track("grant_parameter_role_timelock", controller.grantRole(await controller.PARAMETER_ROLE(), timelockAddress));
  await track("renounce_parameter_role_deployer", controller.renounceRole(await controller.PARAMETER_ROLE(), deployer.address));
  for (const [name, contract] of adminTargets) await track(`renounce_admin_${name}`, contract.renounceRole(ADMIN, deployer.address));

  const feeData = await ethers.provider.getFeeData();
  const effectiveGasPrice = lastGasPrice || feeData.gasPrice || 0n;

  return { timelock, token, sites, claims, controller, hourPools, treasury, gasUsed, totalGas, effectiveGasPrice };
}

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const production = !TEST_CHAINS.has(chainId);
  const demoMode = process.env.SPK_DEMO_MODE === "yes";
  if (production && process.env.SPK_ALLOW_PRODUCTION !== "yes") {
    throw new Error(`chain ${chainId} is not a known test network; set SPK_ALLOW_PRODUCTION=yes only after the owner decides to deploy to production`);
  }
  if (demoMode && production) {
    throw new Error(`SPK_DEMO_MODE=yes is only allowed on test chains (chain ${chainId} is not a known test network)`);
  }
  const config = {
    production,
    demoMode,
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
  const deployerRetainsRegistrar = demoMode || deployer.address.toLowerCase() === config.registrar.toLowerCase();
  const manifest = {
    schema: "policylab.spk_mint_v4_deployment.v1",
    network: network.name,
    chain_id: chainId.toString(),
    deployed_at: new Date().toISOString(),
    deployer: deployer.address,
    demo_mode: demoMode,
    deployer_retains_roles: deployerRetainsRegistrar,
    contracts: {
      timelock: await deployed.timelock.getAddress(),
      token: await deployed.token.getAddress(),
      site_registry: await deployed.sites.getAddress(),
      claim_registry: await deployed.claims.getAddress(),
      mint_controller: await deployed.controller.getAddress(),
      hour_pools: await deployed.hourPools.getAddress(),
    },
    treasury: deployed.treasury,
    effective_gas_price_wei: deployed.effectiveGasPrice.toString(),
    gas_used: {
      ...deployed.gasUsed,
      total: deployed.totalGas.toString(),
    },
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
