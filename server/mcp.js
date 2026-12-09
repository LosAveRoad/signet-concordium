import {
  getLiveTelemetry,
  inspectAccount,
  inspectCis8004Token,
} from "./concordium.js";
import { evaluateZkTrustGate } from "./zk-verifier.js";

const PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = [
  {
    name: "concordium_testnet_status",
    description:
      "Fetch live Concordium Testnet block height, finality timestamp, CIS-8004 <12802,0> agent count, CIS-8 <12801,0> bindings, and Protocol-Level Tokens (PLTs).",
    inputSchema: {
      type: "object",
      properties: {
        forceRefresh: {
          type: "boolean",
          description: "Bypass 12s cache and query Concordium Testnet immediately.",
        },
      },
    },
  },
  {
    name: "verify_cis8004_agent",
    description:
      "Query a live CIS-8004 token on Concordium Testnet <12802,0>, fetch its Agent Card JSON, verify its SHA-256 against the on-chain checksum, and inspect the Concordium owner account.",
    inputSchema: {
      type: "object",
      properties: {
        tokenId: {
          type: "string",
          description: "Hex token ID on CIS-8004 <12802,0>, e.g. 5a00000000000000",
          default: "5a00000000000000",
        },
      },
    },
  },
  {
    name: "evaluate_zk_trust_gate",
    description:
      "Evaluate an AI agent against Signet's Verified by Concordium Web3 ID ZK accountability gate (verifiedHuman, age >= 18, jurisdiction != sanctioned, revocation check) with zero PII disclosure.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: {
          type: "string",
          enum: [
            "verified-evm-agent",
            "verified-solana-agent",
            "revoked-badge-agent",
            "sanctioned-jurisdiction-agent",
            "unverified-anon-agent",
          ],
          default: "verified-evm-agent",
        },
      },
      required: ["profileId"],
    },
  },
  {
    name: "x402_quote_payment",
    description:
      "Generate a live HTTP 402 x402 Sponsored Exact PLT payment requirement on Concordium Testnet (EURQ or tUSDC, zero gas for agent).",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: {
          type: "string",
          enum: [
            "plt-compliance-quote",
            "cis8004-attestation-report",
            "eu-ai-act-audit-seal",
          ],
          default: "plt-compliance-quote",
        },
      },
    },
  },
  {
    name: "verify_audit_ledger",
    description:
      "Verify cryptographic SHA-256 hash chain continuity and Ed25519 attestations across the entire EU AI Act Article 12 SQLite WAL audit ledger.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "inspect_concordium_account",
    description:
      "Query any live Concordium Testnet account address via CCDScan GraphQL to retrieve balance, creation time, transaction count, and explorer URLs.",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "Concordium Testnet Base58 account address",
          default: "3hoBjtL583DTAT7qY5wVweSu6S6RamX2wQnuSsofexaCkd6E7Y",
        },
      },
      required: ["address"],
    },
  },
];

export async function handleMcpJsonRpc(body, deps) {
  const { ledger, x402, gatewayKeys, sse, getAgentCard } = deps;

  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: body?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  const id = body.id ?? null;
  const method = body.method;
  const params = body.params || {};

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: "signet-concordium-mcp",
            version: "1.0.0",
          },
        },
      };
    }

    if (method === "notifications/initialized") {
      return { jsonrpc: "2.0", id, result: { acknowledged: true } };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: { pong: true, ts: new Date().toISOString() } };
    }

    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    }

    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          resources: [
            {
              uri: "signet://agent-card",
              name: "Signet ERC-8004 / CIS-8004 Agent Card",
              mimeType: "application/json",
            },
            {
              uri: "signet://audit-ledger",
              name: "EU AI Act Article 12 Audit Bundle",
              mimeType: "application/json",
            },
          ],
        },
      };
    }

    if (method === "resources/read") {
      if (params.uri === "signet://agent-card") {
        const { json } = getAgentCard();
        return {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [{ uri: params.uri, mimeType: "application/json", text: json }],
          },
        };
      }
      if (params.uri === "signet://audit-ledger") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [
              {
                uri: params.uri,
                mimeType: "application/json",
                text: JSON.stringify(ledger.exportBundle(), null, 2),
              },
            ],
          },
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown resource URI: ${params.uri}` },
      };
    }

    if (method === "tools/call") {
      const toolName = params.name;
      const args = params.arguments || {};
      let output;

      if (toolName === "concordium_testnet_status") {
        output = await getLiveTelemetry(Boolean(args.forceRefresh));
      } else if (toolName === "verify_cis8004_agent") {
        output = await inspectCis8004Token(args.tokenId || "5a00000000000000");
      } else if (toolName === "evaluate_zk_trust_gate") {
        output = evaluateZkTrustGate({ profileId: args.profileId || "verified-evm-agent" }, gatewayKeys);
      } else if (toolName === "x402_quote_payment") {
        const q = x402.createChallenge({
          serviceId: args.serviceId || "plt-compliance-quote",
          resource: "/api/x402/invoke",
        });
        output = {
          httpStatus: 402,
          challengeId: q.challengeId,
          requirement: q.requirement,
          paymentRequiredHeader: q.encodedHeader,
        };
      } else if (toolName === "verify_audit_ledger") {
        output = ledger.verifyChain();
      } else if (toolName === "inspect_concordium_account") {
        output = await inspectAccount(
          args.address || "3hoBjtL583DTAT7qY5wVweSu6S6RamX2wQnuSsofexaCkd6E7Y"
        );
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown MCP tool: ${toolName}` },
        };
      }

      const telemetry = await getLiveTelemetry(false).catch(() => null);
      const entry = ledger.append({
        eventType: "MCP_TOOL_CALL",
        agentId: `mcp:${toolName}`,
        ownerCommitment: "zk_commit_mcp_gateway_operator",
        verdict: "VERIFIED",
        reasonCode: `MCP_${toolName.toUpperCase()}_OK`,
        concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
        concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
        payload: { toolName, args },
      });
      sse.broadcast("mcp_call", { toolName, entryId: entry.entryId, seq: entry.seq });

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(output, null, 2),
            },
          ],
          structuredContent: output,
          auditEntryId: entry.entryId,
          isError: false,
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32000, message: err.message || "MCP execution error" },
    };
  }
}
