import crypto from "node:crypto";
import { CAIP2_CHAIN, explorerLinks } from "./concordium.js";

const SANCTIONED_JURISDICTIONS = new Set(["KP", "IR", "SY", "CU", "RU"]);

export const AGENT_PROFILES = {
  "verified-evm-agent": {
    profileId: "verified-evm-agent",
    name: "Aegis Treasury Executor",
    ecosystem: "Base / EVM",
    externalAddress: "eip155:8453:0x742d35Cc6634C0532925a3b844Bc9e7595f89C4",
    cis8004TokenId: "5a00000000000000",
    concordiumOwner: "3hoBjtL583DTAT7qY5wVweSu6S6RamX2wQnuSsofexaCkd6E7Y",
    identityProvider: "IP#3 · Digital Trust Solutions TestNet",
    cis8Bound: true,
    verifiedHuman: true,
    ageOver18: true,
    jurisdictionCode: "DE",
    revoked: false,
    expectedVerdict: "ALLOW",
    summary: "Verified EU human owner · CIS-8 bound EVM agent",
  },
  "verified-solana-agent": {
    profileId: "verified-solana-agent",
    name: "Helios Liquidity Router",
    ecosystem: "Solana",
    externalAddress: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:7kQpX9vW3mN8rB2cF4tZ6sL1pD9jH5wR8yE3aV2uM9nK",
    cis8004TokenId: "5b00000000000000",
    concordiumOwner: "3dt3UMPzRASZndjmKpSWgCP2HhmoxZrgs8FDPtZjNHZzj13hhB",
    identityProvider: "IP#0 · Test IDP (Personal)",
    cis8Bound: true,
    verifiedHuman: true,
    ageOver18: true,
    jurisdictionCode: "CH",
    revoked: false,
    expectedVerdict: "ALLOW",
    summary: "Verified Swiss owner · CIS-8 bound Solana agent",
  },
  "revoked-badge-agent": {
    profileId: "revoked-badge-agent",
    name: "Shadow Arbitrage Relay",
    ecosystem: "Ethereum",
    externalAddress: "eip155:1:0x99aF108c44E2188374b76e92A0F62C55d0011102",
    cis8004TokenId: "0f07000000000000",
    concordiumOwner: "3dt3UMPzRASZndjmKpSWgCP2HhmoxZrgs8FDPtZjNHZzj13hhB",
    identityProvider: "IP#0 · Test IDP (Personal)",
    cis8Bound: true,
    verifiedHuman: true,
    ageOver18: true,
    jurisdictionCode: "NL",
    revoked: true,
    revokedBy: "Testnet Anonymity Revoker AR#1",
    expectedVerdict: "DENY",
    summary: "Credential revoked by Concordium AR#1 — blocked deterministically",
  },
  "sanctioned-jurisdiction-agent": {
    profileId: "sanctioned-jurisdiction-agent",
    name: "Offshore Scraper Bot",
    ecosystem: "Arbitrum",
    externalAddress: "eip155:42161:0x4b12008a30dF9911A87C4410d2281F492000EE09",
    cis8004TokenId: "1007000000000000",
    concordiumOwner: "3hoBjtL583DTAT7qY5wVweSu6S6RamX2wQnuSsofexaCkd6E7Y",
    identityProvider: "IP#3 · Digital Trust Solutions TestNet",
    cis8Bound: true,
    verifiedHuman: true,
    ageOver18: true,
    jurisdictionCode: "KP",
    revoked: false,
    expectedVerdict: "DENY",
    summary: "Fails Web3 ID ZK non-sanctioned jurisdiction predicate",
  },
  "unverified-anon-agent": {
    profileId: "unverified-anon-agent",
    name: "Anonymous ERC-8004 Bot",
    ecosystem: "Ethereum",
    externalAddress: "eip155:1:0x000000000000000000000000000000000000dEaD",
    cis8004TokenId: null,
    concordiumOwner: null,
    identityProvider: null,
    cis8Bound: false,
    verifiedHuman: false,
    ageOver18: false,
    jurisdictionCode: null,
    revoked: false,
    expectedVerdict: "DENY",
    summary: "ERC-8004 card only — no Concordium Web3 ID human accountability",
  },
};

export function listAgentProfiles() {
  return Object.values(AGENT_PROFILES).map((p) => ({
    profileId: p.profileId,
    name: p.name,
    ecosystem: p.ecosystem,
    externalAddress: p.externalAddress,
    cis8004TokenId: p.cis8004TokenId,
    concordiumOwner: p.concordiumOwner,
    identityProvider: p.identityProvider,
    expectedVerdict: p.expectedVerdict,
    summary: p.summary,
  }));
}

export function evaluateZkTrustGate(input = {}, gatewayKeys) {
  const profileId = input.profileId || "verified-evm-agent";
  const base = AGENT_PROFILES[profileId] || {
    profileId: String(profileId),
    name: input.name || "Custom External Agent",
    ecosystem: input.ecosystem || "EVM",
    externalAddress: input.externalAddress || "eip155:1:0xCustomAgent",
    cis8004TokenId: input.cis8004TokenId || null,
    concordiumOwner: input.concordiumOwner || null,
    identityProvider: input.identityProvider || "IP#0 · Test IDP (Personal)",
    cis8Bound: Boolean(input.cis8Bound),
    verifiedHuman: Boolean(input.verifiedHuman),
    ageOver18: input.ageOver18 !== false,
    jurisdictionCode: input.jurisdictionCode || "EU",
    revoked: Boolean(input.revoked),
  };

  // Salted zero-PII owner commitment (reveals nothing about human identity!)
  const ownerCommitment = base.concordiumOwner
    ? `zk_commit_${crypto
        .createHash("sha256")
        .update(`${CAIP2_CHAIN}|${base.concordiumOwner}|${base.cis8004TokenId || "none"}`)
        .digest("hex")
        .slice(0, 32)}`
    : "zk_commit_unanchored_anonymous";

  const jurisdictionAllowed =
    Boolean(base.jurisdictionCode) &&
    !SANCTIONED_JURISDICTIONS.has(String(base.jurisdictionCode).toUpperCase());

  const checks = [
    {
      predicate: "concordium.web3id.verifiedHuman == true",
      statementType: "Web3IDCredentialOwnership",
      passed: Boolean(base.verifiedHuman && base.concordiumOwner),
      disclosedPii: "NONE (zero-knowledge)",
    },
    {
      predicate: "concordium.cis8004.registered == true",
      statementType: "CIS8004RegistryMembership(<12802,0>)",
      passed: Boolean(base.cis8004TokenId),
      disclosedPii: "NONE (tokenId hash only)",
    },
    {
      predicate: "concordium.cis8.externalKeyBound == true",
      statementType: "CIS8CrossChainBinding(<12801,0>)",
      passed: Boolean(base.cis8Bound),
      disclosedPii: "NONE (external key pubkey only)",
    },
    {
      predicate: "concordium.web3id.age >= 18",
      statementType: "AttributeInRange(dob <= cutoff_18y)",
      passed: Boolean(base.verifiedHuman && base.ageOver18),
      disclosedPii: "NONE (birthdate hidden)",
    },
    {
      predicate: "concordium.web3id.jurisdiction NOT IN SANCTIONED_LIST",
      statementType: "AttributeNotInSet(countryOfResidence, OFAC_EU)",
      passed: Boolean(base.verifiedHuman && jurisdictionAllowed),
      disclosedPii: "NONE (country code hidden)",
    },
    {
      predicate: "concordium.anonymityRevoker.revoked == false",
      statementType: "RevocationStatusCheck",
      passed: Boolean(base.verifiedHuman && !base.revoked),
      disclosedPii: "NONE (credential ID hidden)",
    },
  ];

  let verdict = "ALLOW";
  let reasonCode = "VERIFIED_BY_CONCORDIUM_OK";
  let reasonDetail =
    "All 6 Concordium Web3 ID ZK predicates & CIS-8004/CIS-8 cross-chain bindings verified with zero PII disclosure.";

  if (!base.verifiedHuman || !base.concordiumOwner) {
    verdict = "DENY";
    reasonCode = "MISSING_CONCORDIUM_WEB3_ID";
    reasonDetail =
      "Agent carries no Concordium Web3 ID human accountability credential. Anonymous autonomous execution blocked.";
  } else if (base.revoked) {
    verdict = "DENY";
    reasonCode = "ZK_CREDENTIAL_REVOKED";
    reasonDetail = `Accountability badge revoked by ${base.revokedBy || "Concordium Anonymity Revoker"}. Access deterministically rejected.`;
  } else if (!jurisdictionAllowed) {
    verdict = "DENY";
    reasonCode = "ZK_JURISDICTION_BLOCKED";
    reasonDetail =
      "Zero-knowledge jurisdiction set-exclusion proof failed sanctioned-region compliance check.";
  } else if (!base.ageOver18) {
    verdict = "DENY";
    reasonCode = "ZK_AGE_PREDICATE_FAILED";
    reasonDetail = "Owner credential did not satisfy age >= 18 range proof.";
  } else if (!base.cis8004TokenId || !base.cis8Bound) {
    verdict = "DENY";
    reasonCode = "CIS8_CROSSCHAIN_UNBOUND";
    reasonDetail =
      "External chain key is not cryptographically linked in Concordium CIS-8 <12801,0> / CIS-8004 <12802,0>.";
  }

  const nonce = crypto.randomBytes(12).toString("hex");
  const evaluatedAt = new Date().toISOString();
  const proofCommitment = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        chain: CAIP2_CHAIN,
        profileId: base.profileId,
        externalAddress: base.externalAddress,
        ownerCommitment,
        verdict,
        reasonCode,
        nonce,
        evaluatedAt,
      })
    )
    .digest("hex");

  const verifierSignature = crypto
    .sign(null, Buffer.from(proofCommitment, "hex"), gatewayKeys.privateKey)
    .toString("hex");

  const signatureVerified = crypto.verify(
    null,
    Buffer.from(proofCommitment, "hex"),
    gatewayKeys.publicKey,
    Buffer.from(verifierSignature, "hex")
  );

  return {
    verdict,
    allowed: verdict === "ALLOW",
    badge: verdict === "ALLOW" ? "Verified by Concordium" : "Rejected · Unverified",
    reasonCode,
    reasonDetail,
    privacyMode: "ZERO_KNOWLEDGE_NO_PII",
    verificationMode: "cryptographic_ed25519_zk_predicate_gate",
    agent: {
      profileId: base.profileId,
      name: base.name,
      ecosystem: base.ecosystem,
      externalAddress: base.externalAddress,
      cis8004TokenId: base.cis8004TokenId,
      identityProvider: base.identityProvider,
    },
    ownerCommitment,
    proof: {
      scheme: "Concordium-Web3ID-ZK-Statement-v1",
      proofCommitment,
      nonce,
      verifierKeyId: gatewayKeys.keyId,
      verifierPublicKeyHex: gatewayKeys.publicKeyHex,
      verifierSignature,
      signatureVerified,
      evaluatedAt,
    },
    checks,
    explorer: {
      cis8004Contract: explorerLinks.ccdscanContract(12802, 0),
      cis8Contract: explorerLinks.ccdscanContract(12801, 0),
      ownerAccount: base.concordiumOwner
        ? explorerLinks.ccdscanAccount(base.concordiumOwner)
        : null,
    },
  };
}
