// Shared helpers for SPK mint v4: deploy the stack, build and sign MintPermits.
// Used by the Hardhat tests, the attestor and the mint-leakage benchmark.
const BASIS = Object.freeze({ generation: 1, export: 2, self_consumption: 4, self_use: 4 });

const PERMIT_TYPES = {
  MintPermit: [
    { name: "siteId", type: "bytes32" },
    { name: "startDay", type: "uint32" },
    { name: "endDay", type: "uint32" },
    { name: "basis", type: "uint8" },
    { name: "energyWh", type: "uint64" },
    { name: "evidenceLevel", type: "uint8" },
    { name: "readinessId", type: "bytes32" },
    { name: "policyVersion", type: "uint32" },
    { name: "recipient", type: "address" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
};

const DAY = 86_400;
const dayOf = (isoOrMillis) => Math.floor((typeof isoOrMillis === "number" ? isoOrMillis : Date.parse(isoOrMillis)) / 1000 / DAY);

/**
 * Deploy token, site registry, claim registry and mint controller, and wire roles.
 * @param {object} ethers hardhat ethers
 * @param {object} roles { admin, treasury, attestors: Signer[], registrar?, pauser? }
 */
async function deployMintStack(ethers, { admin, treasury, attestors, registrar = admin, pauser = admin, threshold = 2, epochLength = DAY, epochMintCap = ethers.parseEther("1000000") }) {
  const token = await (await ethers.getContractFactory("SpkToken")).deploy(admin.address);
  const sites = await (await ethers.getContractFactory("SiteRegistry")).deploy(admin.address);
  const claims = await (await ethers.getContractFactory("EnergyClaimRegistry")).deploy(admin.address);
  // Attestors must exist before the threshold can be raised above their count, so deploy with threshold 1.
  const controller = await (await ethers.getContractFactory("MintController")).deploy(
    admin.address, await token.getAddress(), await sites.getAddress(), await claims.getAddress(), treasury.address, 1, epochLength, epochMintCap,
  );
  await token.connect(admin).grantRole(await token.MINTER_ROLE(), await controller.getAddress());
  await claims.connect(admin).grantRole(await claims.SCHEME_ROLE(), await controller.getAddress());
  await sites.connect(admin).grantRole(await sites.REGISTRAR_ROLE(), registrar.address);
  await controller.connect(admin).grantRole(await controller.PAUSER_ROLE(), pauser.address);
  for (const attestor of attestors) await controller.connect(admin).grantRole(await controller.ATTESTOR_ROLE(), attestor.address);
  if (threshold !== 1) await controller.connect(admin).setThreshold(threshold);
  return { token, sites, claims, controller };
}

async function domainFor(controller) {
  const network = await controller.runner.provider.getNetwork();
  return { name: "SPK Mint", version: "4", chainId: network.chainId, verifyingContract: await controller.getAddress() };
}

/** Sign a permit with several attestors; returns signatures sorted by signer address, as the contract requires. */
async function signPermitBy(controller, permit, signers) {
  const domain = await domainFor(controller);
  const signed = await Promise.all(signers.map(async (signer) => ({ address: signer.address.toLowerCase(), signature: await signer.signTypedData(domain, PERMIT_TYPES, permit) })));
  return signed.sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1)).map((s) => s.signature);
}

const POOL_PERMIT_TYPES = {
  PoolPermit: [
    { name: "readinessId", type: "bytes32" },
    { name: "part", type: "uint32" },
    { name: "hourIndexes", type: "uint32[]" },
    { name: "backedWh", type: "uint64[]" },
    { name: "deadline", type: "uint64" },
  ],
};

const RETIRE_PERMIT_TYPES = {
  RetirePermit: [
    { name: "recordId", type: "bytes32" },
    { name: "recordHour", type: "uint32" },
    { name: "energyWh", type: "uint64" },
    { name: "matching", type: "uint8" },
    { name: "hourIndexes", type: "uint32[]" },
    { name: "drawWh", type: "uint64[]" },
    { name: "feeRecipients", type: "address[]" },
    { name: "feeUnits", type: "uint256[]" },
    { name: "retiree", type: "address" },
    { name: "deadline", type: "uint64" },
  ],
};

const RELEASE_PERMIT_TYPES = {
  ReleasePermit: [
    { name: "readinessId", type: "bytes32" },
    { name: "units", type: "uint256" },
    { name: "statementId", type: "bytes32" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
};

const SHIFT_PERMIT_TYPES = {
  ShiftPermit: [
    { name: "shiftId", type: "bytes32" },
    { name: "operator", type: "address" },
    { name: "fromHours", type: "uint32[]" },
    { name: "chargeWh", type: "uint64[]" },
    { name: "toHours", type: "uint32[]" },
    { name: "dischargeWh", type: "uint64[]" },
    { name: "roundTripPpm", type: "uint32" },
    { name: "deadline", type: "uint64" },
  ],
};

/** UTC hour index (hours since 1970) of a pool period written YYYY-MM-DDTHH. */
const hourIndexOf = (period) => Math.floor(Date.parse(`${period}:00:00Z`) / 3_600_000);

async function deployHourPools(ethers, { token, controller }) {
  return (await ethers.getContractFactory("SpkHourPools")).deploy(await token.getAddress(), await controller.getAddress());
}

/** Sign a PoolPermit or RetirePermit for SpkHourPools with several attestors, sorted by signer. */
/** Sign a ReleasePermit (held SPK released after reconciliation) under the mint controller's domain. */
async function signReleaseBy(controller, permit, signers) {
  const domain = await domainFor(controller);
  const signed = await Promise.all(signers.map(async (signer) => ({ address: signer.address.toLowerCase(), signature: await signer.signTypedData(domain, RELEASE_PERMIT_TYPES, permit) })));
  return signed.sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1)).map((s) => s.signature);
}

async function signPoolsBy(pools, types, value, signers) {
  const network = await pools.runner.provider.getNetwork();
  const domain = { name: "SPK Hour Pools", version: "1", chainId: network.chainId, verifyingContract: await pools.getAddress() };
  const signed = await Promise.all(signers.map(async (signer) => ({ address: signer.address.toLowerCase(), signature: await signer.signTypedData(domain, types, value) })));
  return signed.sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1)).map((s) => s.signature);
}

module.exports = { BASIS, PERMIT_TYPES, POOL_PERMIT_TYPES, RELEASE_PERMIT_TYPES, RETIRE_PERMIT_TYPES, SHIFT_PERMIT_TYPES, DAY, dayOf, hourIndexOf, deployMintStack, deployHourPools, domainFor, signPermitBy, signPoolsBy, signReleaseBy };
