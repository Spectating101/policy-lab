// Readiness-gated minting on the policy-bound reference token (SPK-REF, V2).
//
// Closes the two contract-level gaps the V1 gate documents:
//  - V1 trusts any single ORACLE_ROLE key; V2 needs two different keys (a policy
//    signer and a meter signer) to sign the same permit, so one stolen or dishonest
//    key cannot mint alone.
//  - V1 keeps the privileged unsigned mintFromSurplus path; V2 has no unsigned mint.
// It also puts the readiness result on chain: the decision registered for each
// claim IS the readiness ID, so anyone holding the evidence can recompute the five
// checks and confirm which result authorized the mint.
//
// Still trusted (stated, not hidden): the two signers can collude, the claim issuer
// and registrar are trusted to register only gated claims, governance can change
// roles, and the evidence itself stays L0 (declared, not authenticated).
// Local Hardhat research only: SPK-REF is a test token with no value or redemption.
const { ethers } = require("hardhat");

const PERMIT_TYPES = {
  PolicyBoundMint: [
    { name: "claimId", type: "bytes32" },
    { name: "decisionId", type: "bytes32" },
    { name: "sourceHash", type: "bytes32" },
    { name: "evidenceHash", type: "bytes32" },
    { name: "policyId", type: "bytes32" },
    { name: "policyManifestHash", type: "bytes32" },
    { name: "quantityUnits", type: "uint256" },
    { name: "windowStart", type: "uint64" },
    { name: "windowEnd", type: "uint64" },
    { name: "validAfter", type: "uint64" },
    { name: "validBefore", type: "uint64" },
    { name: "recipient", type: "address" },
  ],
};
const CLAIM_UNIT_SCALE = 1_000_000n;

/** The on-chain identity of the readiness policy: which checks, which tolerance, PASS required. */
function readinessPolicyBinding() {
  const manifest = {
    schema: "policylab.claim_readiness.v1",
    checks: ["CLAIM_WITHIN_FILE", "NOT_CLAIMED_ELSEWHERE", "MATCHES_INDEPENDENT_RECORD", "PHYSICALLY_POSSIBLE", "SITE_RECORDS"],
    default_record_tolerance: 0.05,
    required_status: "PASS",
    decision_id: "readiness_id (SHA-256 of the readiness result body)",
  };
  return {
    manifest,
    policyId: ethers.id("policylab.claim_readiness.v1"),
    manifestHash: ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(manifest))),
    version: 1n,
    uri: "urn:policylab:claim-readiness:v1",
  };
}

/** Deploy PolicyRegistry, ClaimRegistry and the V2 token, publish the readiness policy, grant roles. */
async function deployPolicyBoundStack(roles) {
  const { admin, claimIssuer, registrar, policySigner, meterSigner, executor, treasury, stability } = roles;
  const distinct = new Set([policySigner.address, meterSigner.address]);
  if (distinct.size !== 2) throw new Error("policy and meter signers must be different keys");
  const binding = readinessPolicyBinding();
  const policies = await (await ethers.getContractFactory("PolicyRegistry")).deploy(admin.address);
  const claims = await (await ethers.getContractFactory("ClaimRegistry")).deploy(admin.address, policies.target);
  await policies.connect(admin).publishPolicy(binding.policyId, binding.manifestHash, binding.version, binding.uri);
  if (claimIssuer.address !== admin.address) {
    await claims.connect(admin).grantRole(await claims.CLAIM_ISSUER_ROLE(), claimIssuer.address);
  }
  const token = await (await ethers.getContractFactory("SolarPunkPolicyBoundReferenceV2")).deploy(
    admin.address, policies.target, claims.target, binding.policyId, treasury.address, stability.address,
  );
  await token.connect(admin).grantRole(await token.EXECUTOR_ROLE(), executor.address);
  await token.connect(admin).grantRole(await token.DECISION_REGISTRAR_ROLE(), registrar.address);
  await token.connect(admin).grantRole(await token.POLICY_SIGNER_ROLE(), policySigner.address);
  await token.connect(admin).grantRole(await token.METER_SIGNER_ROLE(), meterSigner.address);
  return { token, claims, policies, binding };
}

function requireAllowed(gated) {
  if (!gated || gated.allowed !== true || gated.readiness?.status !== "PASS") {
    throw new Error(`Refusing to sign: readiness gate did not allow this mint (${gated?.reason || "no PASS result"}).`);
  }
  if (!gated.source_payload_json || !Number.isSafeInteger(gated.mint_whole_kwh) || gated.mint_whole_kwh <= 0
      || !/^[0-9a-f]{64}$/.test(gated.readiness.readiness_id || "") || !/^[0-9a-f]{64}$/.test(gated.evidence_hash || "")) {
    throw new Error("Refusing to sign: incomplete gate result.");
  }
}

/** The permit both signers sign. Pure: no chain writes. */
async function buildPermit(stack, gated, recipient) {
  requireAllowed(gated);
  const block = await ethers.provider.getBlock("latest");
  const now = BigInt(block.timestamp);
  return {
    claimId: ethers.keccak256(ethers.toUtf8Bytes(`claim|${gated.source_payload_json}`)),
    decisionId: `0x${gated.readiness.readiness_id}`,
    sourceHash: ethers.keccak256(ethers.toUtf8Bytes(gated.source_payload_json)),
    evidenceHash: `0x${gated.evidence_hash}`,
    policyId: stack.binding.policyId,
    policyManifestHash: stack.binding.manifestHash,
    quantityUnits: BigInt(gated.mint_whole_kwh) * CLAIM_UNIT_SCALE,
    windowStart: BigInt(gated.window.start),
    windowEnd: BigInt(gated.window.end),
    validAfter: now - 60n,
    validBefore: now + 3600n,
    recipient,
  };
}

async function signPermit(stack, permit, signer) {
  const network = await ethers.provider.getNetwork();
  const domain = {
    name: "SolarPunkPolicyBoundReferenceV2",
    version: "1",
    chainId: Number(network.chainId),
    verifyingContract: await stack.token.getAddress(),
  };
  return signer.signTypedData(domain, PERMIT_TYPES, permit);
}

/**
 * Register the gated claim on chain, bind its readiness ID as the decision, collect
 * both signatures and mint. Each role acts with its own key.
 */
async function mintGatedOnPolicyBound(stack, gated, { claimIssuer, registrar, policySigner, meterSigner, executor, recipient }) {
  const permit = await buildPermit(stack, gated, recipient);
  const { claims, token, binding } = stack;
  await (await claims.connect(claimIssuer).createClaim(
    permit.claimId, permit.evidenceHash, binding.policyId, binding.manifestHash, binding.version,
    permit.quantityUnits, 6, recipient,
  )).wait();
  await (await claims.connect(claimIssuer).issueClaim(permit.claimId, permit.quantityUnits)).wait();
  await (await claims.connect(claimIssuer).activateClaim(permit.claimId)).wait();
  await (await token.connect(registrar).registerResearchDecision(permit.claimId, permit.decisionId)).wait();

  const policySignature = await signPermit(stack, permit, policySigner);
  const meterSignature = await signPermit(stack, permit, meterSigner);
  const tx = await token.connect(executor).mintWithPermit(permit, policySignature, meterSignature);
  const receipt = await tx.wait();
  return {
    contract: "SolarPunkPolicyBoundReferenceV2",
    token_symbol: await token.symbol(),
    claim_id: permit.claimId,
    decision_id: permit.decisionId,
    readiness_id: gated.readiness.readiness_id,
    source_hash: permit.sourceHash,
    attestation_hash: await token.hashPermit(permit),
    tx_hash: receipt.hash,
    block_number: receipt.blockNumber,
    surplus_kwh: gated.mint_whole_kwh,
    minted_spk: ethers.formatEther(BigInt(gated.mint_whole_kwh) * 10n ** 18n),
    signers: { policy: policySigner.address, meter: meterSigner.address },
  };
}

module.exports = {
  PERMIT_TYPES,
  readinessPolicyBinding,
  deployPolicyBoundStack,
  buildPermit,
  signPermit,
  mintGatedOnPolicyBound,
};
