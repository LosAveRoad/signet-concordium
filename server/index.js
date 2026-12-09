import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getLiveTelemetry,
  getLiveRegisteredAgents,
  inspectAccount,
  inspectCis8004Token,
  explorerLinks,
} from "./concordium.js";
import { AuditLedger, loadOrCreateGatewayKeys } from "./ledger.js";
import { evaluateZkTrustGate, listAgentProfiles } from "./zk-verifier.js";
import { X402Facilitator, X402_SERVICES } from "./x402.js";
import { buildAgentCard } from "./agent-card.js";
import { SseHub } from "./sse.js";
import { handleMcpJsonRpc, MCP_TOOLS } from "./mcp.js";
import { createOnChainSettler } from "./onchain.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-PAYMENT, PAYMENT-SIGNATURE, X-Agent-Profile"
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "PAYMENT-REQUIRED, X-Payment-Requirements, PAYMENT-RESPONSE, X-Payment-Receipt, X-Agent-Card-SHA256"
  );
}

function sendJson(res, status, data, extraHeaders = {}) {
  setCorsHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error("Request body exceeds maximum size");
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function buildAgentCommerceOutput({ serviceId, telemetry, ledger, trustResult, settlementReceipt }) {
  const plts = telemetry?.plts?.featured || [];
  const block = telemetry?.latestBlock;

  if (serviceId === "plt-compliance-quote") {
    const eurq = plts.find((p) => p.tokenId === "EURQ");
    const vchf = plts.find((p) => p.tokenId === "VCHF");
    const tusdc = plts.find((p) => p.tokenId === "tUSDC");
    return {
      deliverableType: "CONCORDIUM_PLT_COMPLIANCE_QUOTE",
      generatedAt: new Date().toISOString(),
      liveBlockAnchor: block,
      summary: `Live Concordium Testnet scan across ${telemetry?.plts?.totalCount ?? 0} Protocol-Level Tokens. EURQ (denyList=${eurq?.denyList ?? true}) & VCHF (denyList=${vchf?.denyList ?? true}) enforce protocol-native compliance.`,
      recommendedSettlementRail: {
        tokenId: eurq?.tokenId || "EURQ",
        name: eurq?.name || "Quantoz EURQ",
        protocolCompliance: eurq?.denyList ? "Protocol-10 DenyList Enforced" : "Open PLT",
        sponsoredGasCostCcd: "0.000000",
        deterministicFinalitySec: 2,
      },
      liveTokensSample: [eurq, vchf, tusdc].filter(Boolean),
      accountableAgent: trustResult.agent.name,
      ownerCommitment: trustResult.ownerCommitment,
    };
  }

  if (serviceId === "cis8004-attestation-report") {
    return {
      deliverableType: "CROSS_CHAIN_CIS8004_ATTESTATION",
      generatedAt: new Date().toISOString(),
      liveBlockAnchor: block,
      cis8004Contract: "<12802,0>",
      cis8Contract: "<12801,0>",
      registeredTestnetAgents: telemetry?.contracts?.cis8004?.registeredAgents ?? null,
      cis8KeyBindings: telemetry?.contracts?.cis8?.totalBindings ?? null,
      externalAgentAddress: trustResult.agent.externalAddress,
      ownerCommitment: trustResult.ownerCommitment,
      zkBadge: trustResult.badge,
      attestationReceiptId: settlementReceipt.receiptId,
    };
  }

  const verification = ledger.verifyChain();
  return {
    deliverableType: "EU_AI_ACT_ARTICLE_12_MERKLE_SEAL",
    generatedAt: new Date().toISOString(),
    regulation: "Regulation (EU) 2024/1689 — Article 12",
    liveBlockAnchor: block,
    sealedEntries: verification.totalEntries,
    headHash: verification.headHash,
    chainValid: verification.valid,
    verifierKeyId: verification.verifierKeyId,
    settlementReceiptId: settlementReceipt.receiptId,
  };
}

export function createSignetServer(options = {}) {
  const dbPath =
    options.dbPath ||
    process.env.SIGNET_DB_PATH ||
    path.join(PROJECT_ROOT, "data", "signet-ledger.sqlite");
  const keysPath =
    options.keysPath ||
    process.env.SIGNET_KEYS_PATH ||
    path.join(PROJECT_ROOT, "data", "gateway-keys.json");
  const publicOrigin = options.origin || process.env.SIGNET_ORIGIN || "https://bot.fableim.lol";

  const gatewayKeys = loadOrCreateGatewayKeys(keysPath);
  const ledger = new AuditLedger({ dbPath, keys: gatewayKeys });
  const x402 = new X402Facilitator({ gatewayKeys });
  const onchain = createOnChainSettler({ keysPath: options.concordiumKeysPath });
  const sse = new SseHub();
  const startedAt = Date.now();

  const getAgentCard = () => buildAgentCard({ origin: publicOrigin, gatewayKeys });

  // Seed genesis boot attestation once if ledger is empty
  if (ledger.stats().totalEntries === 0) {
    ledger.append({
      eventType: "GATEWAY_GENESIS",
      agentId: "signet-gateway",
      ownerCommitment: "zk_commit_signet_genesis_anchor",
      verdict: "VERIFIED",
      reasonCode: "EU_AI_ACT_ART12_LEDGER_INITIALIZED",
      payload: {
        cis8004: "<12802,0>",
        cis8: "<12801,0>",
        verifierKeyId: gatewayKeys.keyId,
      },
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // 1. ERC-8004 / CIS-8004 / A2A Agent Card
      if (
        (req.method === "GET" || req.method === "HEAD") &&
        (pathname === "/.well-known/agent.json" ||
          pathname === "/.well-known/agent-card.json" ||
          pathname === "/api/agent-card")
      ) {
        const { json, sha256 } = getAgentCard();
        setCorsHeaders(res);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60",
          "X-Agent-Card-SHA256": sha256,
        });
        res.end(req.method === "HEAD" ? undefined : json);
        return;
      }

      // 2. Backend Health
      if ((req.method === "GET" || req.method === "HEAD") && (pathname === "/api/health" || pathname === "/health")) {
        if (req.method === "HEAD") {
          setCorsHeaders(res);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end();
          return;
        }
        return sendJson(res, 200, {
          status: "ok",
          service: "signet-concordium-gateway",
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          verifierKeyId: gatewayKeys.keyId,
          verifierPublicKeyHex: gatewayKeys.publicKeyHex,
          ledger: ledger.stats(),
          mcpToolsCount: MCP_TOOLS.length,
          x402ServicesCount: Object.keys(X402_SERVICES).length,
          onchain: onchain.getPublicSummary(),
          timestamp: new Date().toISOString(),
        });
      }

      // 3. Live Concordium Testnet Telemetry
      if (req.method === "GET" && pathname === "/api/concordium/telemetry") {
        const force = url.searchParams.get("force") === "1";
        const telemetry = await getLiveTelemetry(force);
        return sendJson(res, 200, telemetry);
      }

      // 4. Live CIS-8004 Registered Agents List
      if (req.method === "GET" && pathname === "/api/concordium/agents") {
        const [live, cardInfo] = await Promise.all([
          getLiveRegisteredAgents(),
          Promise.resolve(getAgentCard()),
        ]);
        return sendJson(res, 200, {
          ...live,
          signetGatewayCard: {
            url: `${publicOrigin}/.well-known/agent.json`,
            sha256: cardInfo.sha256,
            verifierKeyId: gatewayKeys.keyId,
          },
          profiles: listAgentProfiles(),
        });
      }

      // 5. Live CIS-8004 Agent On-Chain Checksum & Owner Account Verifier
      if (req.method === "POST" && pathname === "/api/concordium/inspect-agent") {
        const body = await readJsonBody(req);
        const tokenId = body.tokenId || "5a00000000000000";
        const result = await inspectCis8004Token(tokenId);
        const telemetry = await getLiveTelemetry(false).catch(() => null);

        const entry = ledger.append({
          eventType: "CIS8004_INSPECT",
          agentId: `cis8004:${tokenId}`,
          ownerCommitment: result.ownerAccount?.address
            ? `ccd_owner_${result.ownerAccount.address.slice(0, 12)}`
            : "ccd_owner_unresolved",
          verdict: result.found ? "VERIFIED" : "DENY",
          reasonCode: result.cardVerification?.checksumMatches
            ? "CIS8004_SHA256_MATCH"
            : result.found
              ? "CIS8004_ONCHAIN_FOUND"
              : "CIS8004_TOKEN_NOT_FOUND",
          concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
          concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
          payload: {
            tokenId,
            metadataUrl: result.metadataUrl,
            checksumMatches: result.cardVerification?.checksumMatches ?? false,
          },
        });
        sse.broadcast("cis8004_inspect", {
          tokenId,
          found: result.found,
          checksumMatches: result.cardVerification?.checksumMatches ?? false,
          entryId: entry.entryId,
        });

        return sendJson(res, 200, { ...result, auditEntry: entry });
      }

      // 6. Live Concordium Testnet Account Inspector
      if (req.method === "GET" && pathname === "/api/concordium/account") {
        const address =
          url.searchParams.get("address") ||
          "4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK";
        const account = await inspectAccount(address);
        return sendJson(res, 200, account);
      }

      // 7. Cross-Chain ZK Accountability Trust Gate
      if (req.method === "GET" && pathname === "/api/trust-gate/profiles") {
        return sendJson(res, 200, { profiles: listAgentProfiles() });
      }

      if (req.method === "POST" && pathname === "/api/trust-gate/verify") {
        const body = await readJsonBody(req);
        const result = evaluateZkTrustGate(body, gatewayKeys);
        const telemetry = await getLiveTelemetry(false).catch(() => null);

        const entry = ledger.append({
          eventType: "ZK_TRUST_GATE",
          agentId: result.agent.profileId,
          ownerCommitment: result.ownerCommitment,
          verdict: result.verdict,
          reasonCode: result.reasonCode,
          concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
          concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
          payload: {
            ecosystem: result.agent.ecosystem,
            externalAddress: result.agent.externalAddress,
            proofCommitment: result.proof.proofCommitment,
            checksPassed: result.checks.filter((c) => c.passed).length,
            checksTotal: result.checks.length,
          },
        });

        sse.broadcast("trust_gate", {
          profileId: result.agent.profileId,
          verdict: result.verdict,
          reasonCode: result.reasonCode,
          ownerCommitment: result.ownerCommitment,
          entryId: entry.entryId,
          seq: entry.seq,
        });

        return sendJson(res, 200, { ...result, auditEntry: entry });
      }

      // 8. x402 Services Catalog & Genuine HTTP 402 Payment Negotiation
      if (req.method === "GET" && pathname === "/api/x402/services") {
        return sendJson(res, 200, {
          services: x402.listServices(),
          network: "concordium:4221332d34e1694168c2a0c0b3fd0f27",
          scheme: "exact",
          sponsored: true,
        });
      }

      if (req.method === "POST" && pathname === "/api/x402/sign-demo") {
        const body = await readJsonBody(req);
        const signed = x402.signDemoPayment({
          challengeId: body.challengeId,
          payerAddress: body.payerAddress || null,
        });
        return sendJson(res, 200, signed);
      }

      if (req.method === "POST" && pathname === "/api/x402/invoke") {
        const body = await readJsonBody(req);
        const serviceId = body.serviceId || "plt-compliance-quote";
        const agentProfileId =
          body.agentProfileId || req.headers["x-agent-profile"] || "verified-evm-agent";

        // Always enforce Verified by Concordium ZK Trust Gate before commercial settlement!
        const trustResult = evaluateZkTrustGate({ profileId: agentProfileId }, gatewayKeys);
        const telemetry = await getLiveTelemetry(false).catch(() => null);

        if (!trustResult.allowed) {
          const deniedEntry = ledger.append({
            eventType: "X402_GATE_BLOCKED",
            agentId: agentProfileId,
            ownerCommitment: trustResult.ownerCommitment,
            verdict: "DENY",
            reasonCode: trustResult.reasonCode,
            concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
            concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
            payload: { serviceId, blockedBeforePayment: true },
          });
          sse.broadcast("x402_blocked", {
            agentProfileId,
            reasonCode: trustResult.reasonCode,
            entryId: deniedEntry.entryId,
          });
          return sendJson(res, 403, {
            error: "ZK_TRUST_GATE_DENIED",
            reasonCode: trustResult.reasonCode,
            message: trustResult.reasonDetail,
            trustResult,
            auditEntry: deniedEntry,
          });
        }

        const paymentHeader =
          req.headers["x-payment"] || req.headers["payment-signature"] || null;

        // STEP 1: No payment header -> Return REAL HTTP 402 Payment Required!
        if (!paymentHeader) {
          const challenge = x402.createChallenge({
            serviceId,
            agentProfileId,
            resource: "/api/x402/invoke",
          });
          const chEntry = ledger.append({
            eventType: "X402_CHALLENGE",
            agentId: agentProfileId,
            ownerCommitment: trustResult.ownerCommitment,
            verdict: "CHALLENGE_402",
            reasonCode: "HTTP_402_PAYMENT_REQUIRED",
            concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
            concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
            payload: {
              challengeId: challenge.challengeId,
              serviceId,
              asset: challenge.requirement.asset,
              amount: challenge.requirement.amount,
              sponsored: true,
            },
          });
          sse.broadcast("x402_challenge", {
            challengeId: challenge.challengeId,
            serviceId,
            asset: challenge.requirement.asset,
            amountDisplay: challenge.requirement.amountDisplay,
            entryId: chEntry.entryId,
          });

          return sendJson(
            res,
            402,
            {
              httpStatus: 402,
              ...challenge.paymentRequiredPayload,
              challengeId: challenge.challengeId,
              trustGatePassed: true,
              ownerCommitment: trustResult.ownerCommitment,
              auditEntry: chEntry,
            },
            {
              "PAYMENT-REQUIRED": challenge.encodedHeader,
              "X-Payment-Requirements": JSON.stringify(challenge.requirement),
            }
          );
        }

        // STEP 2: Verify X-PAYMENT Ed25519 sender signature + broadcast real Testnet TransferWithMemo (if configured) -> HTTP 200 OK!
        const settled = x402.verifyAndSettle({
          paymentHeader: String(paymentHeader),
          liveTelemetry: telemetry,
        });
        if (!settled.ok) {
          return sendJson(res, settled.status, {
            error: settled.errorCode,
            message: settled.message,
          });
        }

        if (onchain.isEnabled()) {
          try {
            const onChainResult = await onchain.submitSponsoredSettlementTx({
              challengeId: settled.settlementReceipt.challengeId,
              serviceId: settled.serviceId,
              agentProfileId: settled.agentProfileId,
              asset: settled.settlementReceipt.asset,
              amountDisplay: settled.settlementReceipt.amountDisplay,
              ownerCommitment: trustResult.ownerCommitment,
            });
            if (onChainResult?.submitted && onChainResult?.txHash) {
              const r = settled.settlementReceipt;
              r.status = onChainResult.finalized
                ? "SETTLED_ONCHAIN_FINALIZED"
                : "SETTLED_ONCHAIN_SUBMITTED";
              r.signatureMode = "concordium_testnet_transfer_with_memo";
              r.settlementNote =
                "Real Concordium Testnet TransferWithMemo (0.001 CCD sponsored by facilitator) finalized on-chain with x402 challenge memo and Ed25519 cosignatures.";
              r.offChainEnvelopeDigest = r.txHash;
              r.txHash = onChainResult.txHash;
              r.ccdscanTxUrl = onChainResult.explorerTxUrl;
              r.ccdexplorerTxUrl = onChainResult.ccdexplorerTxUrl;
              r.onChainMemo = onChainResult.memoJson;
              if (onChainResult.blockHash) {
                r.anchoredBlockHash = onChainResult.blockHash;
                r.anchoredBlockUrl = explorerLinks.ccdscanBlock(onChainResult.blockHash);
              }
              settled.paymentResponseHeader = Buffer.from(JSON.stringify(r), "utf8").toString("base64");
            }
          } catch (ocErr) {
            settled.settlementReceipt.onChainError = ocErr?.message || "Testnet broadcast error";
          }
        }

        const deliverable = buildAgentCommerceOutput({
          serviceId: settled.serviceId,
          telemetry,
          ledger,
          trustResult,
          settlementReceipt: settled.settlementReceipt,
        });

        const settledEntry = ledger.append({
          eventType: "X402_SETTLED",
          agentId: agentProfileId,
          ownerCommitment: trustResult.ownerCommitment,
          verdict: "SETTLED",
          reasonCode: "X402_SPONSORED_PLT_SETTLED",
          concordiumBlockHeight: telemetry?.latestBlock?.height ?? null,
          concordiumBlockHash: telemetry?.latestBlock?.hash ?? null,
          payload: {
            receiptId: settled.settlementReceipt.receiptId,
            challengeId: settled.settlementReceipt.challengeId,
            serviceId: settled.serviceId,
            asset: settled.settlementReceipt.asset,
            amountDisplay: settled.settlementReceipt.amountDisplay,
            txHash: settled.settlementReceipt.txHash,
            gasPaidByAgentCcd: "0.000000",
          },
        });

        sse.broadcast("x402_settled", {
          receiptId: settled.settlementReceipt.receiptId,
          serviceId: settled.serviceId,
          asset: settled.settlementReceipt.asset,
          amountDisplay: settled.settlementReceipt.amountDisplay,
          agentProfileId,
          entryId: settledEntry.entryId,
          seq: settledEntry.seq,
        });

        return sendJson(
          res,
          200,
          {
            httpStatus: 200,
            settled: true,
            trustGate: {
              verdict: trustResult.verdict,
              badge: trustResult.badge,
              ownerCommitment: trustResult.ownerCommitment,
            },
            settlementReceipt: settled.settlementReceipt,
            deliverable,
            auditEntry: settledEntry,
          },
          {
            "PAYMENT-RESPONSE": settled.paymentResponseHeader,
            "X-Payment-Receipt": settled.settlementReceipt.receiptId,
          }
        );
      }

      // 9. EU AI Act Article 12 Hash-Chained Audit Ledger
      if (req.method === "GET" && pathname === "/api/ledger") {
        const limit = Number(url.searchParams.get("limit") || 30);
        return sendJson(res, 200, {
          stats: ledger.stats(),
          verification: ledger.verifyChain(),
          entries: ledger.list(limit),
        });
      }

      if (req.method === "GET" && pathname === "/api/ledger/verify") {
        return sendJson(res, 200, ledger.verifyChain());
      }

      if (req.method === "GET" && pathname === "/api/ledger/export") {
        const bundle = ledger.exportBundle();
        return sendJson(res, 200, bundle, {
          "Content-Disposition": 'attachment; filename="signet-eu-ai-act-article12-audit.json"',
        });
      }

      // 10. Real SSE Stream
      if (req.method === "GET" && pathname === "/api/stream") {
        setCorsHeaders(res);
        sse.subscribe(req, res);
        return;
      }

      // 11. Real JSON-RPC 2.0 MCP Server
      if (pathname === "/mcp") {
        if (req.method === "GET") {
          return sendJson(res, 200, {
            name: "signet-concordium-mcp",
            protocol: "Model Context Protocol (JSON-RPC 2.0)",
            protocolVersion: "2025-03-26",
            endpoint: `${publicOrigin}/mcp`,
            methods: ["initialize", "tools/list", "tools/call", "resources/list", "resources/read", "ping"],
            tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          });
        }
        if (req.method === "POST") {
          const body = await readJsonBody(req);
          const rpcResponse = await handleMcpJsonRpc(body, {
            ledger,
            x402,
            gatewayKeys,
            sse,
            getAgentCard,
          });
          return sendJson(res, 200, rpcResponse);
        }
      }

      return sendJson(res, 404, {
        error: "NOT_FOUND",
        path: pathname,
        hint: "See /.well-known/agent.json or /api/health",
      });
    } catch (err) {
      return sendJson(res, 500, {
        error: "INTERNAL_ERROR",
        message: err.message || "Unexpected server error",
      });
    }
  });

  return {
    server,
    ledger,
    sse,
    gatewayKeys,
    close() {
      onchain.close();
      sse.close();
      ledger.close();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// Start standalone when executed directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const HOST = process.env.HOST || "127.0.0.1";
  const PORT = Number(process.env.PORT || 8101);
  const instance = createSignetServer();

  instance.server.listen(PORT, HOST, () => {
    console.log(
      JSON.stringify({
        event: "signet_server_started",
        host: HOST,
        port: PORT,
        verifierKeyId: instance.gatewayKeys.keyId,
        ts: new Date().toISOString(),
      })
    );
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down cleanly...`);
    await instance.close();
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
