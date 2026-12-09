import crypto from "node:crypto";
import {
  CAIP2_CHAIN,
  X402_NETWORK,
  CIS8004_CONTRACT,
  CIS8_CONTRACT,
  explorerLinks,
} from "./concordium.js";
import { RESOURCE_SERVER_ADDRESS, FACILITATOR_SPONSOR_ADDRESS } from "./x402.js";

export function buildAgentCard({ origin = "https://bot.fableim.lol", gatewayKeys }) {
  const card = {
    schemaVersion: "1.0.0",
    name: "Signet — Concordium Trusted Agent Gateway",
    description:
      "Accountable cross-chain AI agent commerce & ZK trust gateway. Bridges ERC-8004 agents (EVM & Solana) to Concordium Web3 ID human accountability, CIS-8004/CIS-8 registries, x402 Sponsored PLT settlement, EU AI Act Article 12 hash-chained auditing, and JSON-RPC 2.0 MCP.",
    url: `${origin}/.well-known/agent.json`,
    version: "1.0.0",
    provider: {
      organization: "Signet Gateway",
      url: origin,
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json"],
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      x402Payments: true,
      mcpJsonRpc: true,
      zkAccountabilityGate: true,
    },
    authentication: {
      schemes: ["concordium-web3id-zk", "x402-concordium-exact-sponsored"],
    },
    endpoints: {
      agentCard: `${origin}/.well-known/agent.json`,
      a2aCard: `${origin}/.well-known/agent-card.json`,
      mcp: `${origin}/mcp`,
      x402Invoke: `${origin}/api/x402/invoke`,
      trustGate: `${origin}/api/trust-gate/verify`,
      liveTelemetry: `${origin}/api/concordium/telemetry`,
      auditLedger: `${origin}/api/ledger`,
      sseStream: `${origin}/api/stream`,
    },
    skills: [
      {
        id: "concordium-cis8004-verify",
        name: "CIS-8004 On-Chain Agent Verification",
        description:
          "Fetches on-chain metadataChecksum from Concordium Testnet <12802,0>, validates remote Agent Card SHA-256 integrity, and inspects the Concordium owner account.",
        tags: ["concordium", "cis-8004", "erc-8004", "verification"],
      },
      {
        id: "web3id-zk-trust-gate",
        name: "Verified by Concordium ZK Gate",
        description:
          "Evaluates zero-knowledge Web3 ID predicates (verifiedHuman, age >= 18, non-sanctioned jurisdiction, not revoked) without exposing PII.",
        tags: ["zkp", "web3-id", "compliance", "privacy"],
      },
      {
        id: "x402-sponsored-plt-commerce",
        name: "x402 Sponsored PLT Agent Commerce",
        description:
          "Negotiates HTTP 402 Payment Required with Concordium Protocol-Level Tokens (EURQ, tUSDC) and facilitator-sponsored zero-gas settlement.",
        tags: ["x402", "plt", "sponsored-tx", "payments"],
      },
      {
        id: "eu-ai-act-article12-audit",
        name: "EU AI Act Article 12 Audit Ledger",
        description:
          "Records every trust-gate decision, payment, and MCP call into an Ed25519-signed SHA-256 hash chain stored in SQLite WAL.",
        tags: ["eu-ai-act", "audit", "accountability"],
      },
    ],
    concordium: {
      chain: CAIP2_CHAIN,
      network: "Concordium Testnet",
      networkId: "testnet",
      badge: "Verified by Concordium",
      contracts: {
        cis8004: CIS8004_CONTRACT.address,
        cis8: CIS8_CONTRACT.address,
        cis8004Explorer: explorerLinks.ccdscanContract(12802, 0),
        cis8Explorer: explorerLinks.ccdscanContract(12801, 0),
      },
      owner: {
        account: RESOURCE_SERVER_ADDRESS,
        caip10: `${CAIP2_CHAIN}:${RESOURCE_SERVER_ADDRESS}`,
        explorer: explorerLinks.ccdscanAccount(RESOURCE_SERVER_ADDRESS),
      },
      externalReference: {
        contract: CIS8_CONTRACT.address,
        kind: "Cis8",
        key: {
          namespace: "signet-gateway",
          keyType: "ed25519",
          keyId: gatewayKeys.keyId,
          publicKeyHex: gatewayKeys.publicKeyHex,
        },
        linkedCrossChainIdentities: [
          "eip155:8453:0x742d35Cc6634C0532925a3b844Bc9e7595f89C4",
          "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:7kQpX9vW3mN8rB2cF4tZ6sL1pD9jH5wR8yE3aV2uM9nK",
        ],
      },
      zkAccountability: {
        disclosurePolicy: "ZERO_PII",
        motto: "Verify once. Prove everywhere. Reveal nothing.",
        predicates: [
          "verifiedHuman == true",
          "age >= 18",
          "jurisdiction NOT IN SANCTIONED_LIST",
          "anonymityRevoker.revoked == false",
        ],
      },
    },
    x402: {
      version: 2,
      scheme: "exact",
      network: X402_NETWORK,
      sponsored: true,
      feePayer: FACILITATOR_SPONSOR_ADDRESS,
      acceptedAssets: ["EURQ", "tUSDC"],
      endpoint: `${origin}/api/x402/invoke`,
    },
    erc8004: {
      standard: "ERC-8004 / CIS-8004 Trustless + Accountable Agents",
      accountabilityExtension: "Concordium Web3 ID ZK Human Anchor",
      euAiActArticle12: `${origin}/api/ledger/export`,
    },
  };

  const json = JSON.stringify(card, null, 2);
  const sha256 = crypto.createHash("sha256").update(json, "utf8").digest("hex");
  return { card, json, sha256 };
}
