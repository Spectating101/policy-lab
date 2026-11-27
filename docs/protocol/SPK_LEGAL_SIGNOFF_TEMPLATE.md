# Legal sign-off for SPK distribution

`scripts/deploy_spk_sale.js` refuses to deploy a sale on any production network unless `deploy/LEGAL_SIGNOFF.json` exists, is complete, has not expired, covers the target chain, and records the owner's approval. This page is the template and the brief for counsel.

## The file

```json
{
  "counsel": "Name of the firm and responsible lawyer",
  "jurisdictions": ["Where buyers may be located", "Where the issuer is established"],
  "opinion_reference": "Reference or file number of the written opinion",
  "signed_on": "YYYY-MM-DD",
  "expires_on": "YYYY-MM-DD",
  "chain_ids": [8453],
  "scope": "SPK distribution",
  "approved_by_owner": true,
  "conditions": ["Any conditions counsel attached, e.g. allowlist only KYC-verified buyers outside excluded countries"]
}
```

Commit the file with the opinion's reference, never with the opinion itself. Give it an expiry no later than counsel's review date, so a stale opinion stops deployments by itself.

## What counsel needs to know

- **What SPK is.** An ERC-20 issued only when independent attestors sign that a registered solar site produced energy. Issuance is scaled down by the strength of the evidence: 80% without an independent record, 95.238% with one.
- **What backs it.** Nothing is redeemed: there is no reserve, no peg and no redemption promise in the v4 contracts. The backing is the verified energy record, not money.
- **How it would be distributed.** The sale module sells only SPK that was already minted and deposited by a seller. The terms are a fixed price in a stablecoin, an allowlist, a per-buyer cap and a fixed window. It cannot create SPK.
- **Who controls it.** A timelock, proposed through by a multisig; a guardian who can only pause; and attestors run by independent organisations.

## Questions to put to counsel

1. **Classification.** In each target jurisdiction, is SPK a security, an e-money or payment token, a commodity, a utility token, or a renewable-energy attribute? Does the answer change if purchasers expect its price to rise?
2. **Seller obligations.** Does selling SPK from the treasury, or letting producers sell through the module, require registration, a licence, a prospectus or a white paper (for example under MiCA in the EU)?
3. **Energy claims.** Can SPK be described as backed by, or representing, renewable energy without breaching green-claims or certificate rules? Must it be reconciled with national certificate registries?
4. **Buyers.** What KYC and AML checks must happen before allowlisting? Which countries must be excluded?
5. **Tax.** How are minting, selling and fees treated for producers, the treasury and buyers?
6. **Liability.** What disclosures must accompany the sale? Who is liable if an attestor signs a false claim?

## The owner's decision

`approved_by_owner: true` is the owner's own decision to distribute. It is not inferred from anything else, and it is never set by tooling.
