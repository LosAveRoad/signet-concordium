import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createSignetServer } from "../index.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "signet-test-"));
const dbPath = path.join(tmpDir, "test-ledger.sqlite");
const keysPath = path.join(tmpDir, "test-keys.json");

let app;
let baseUrl;

test.before(async () => {
  app = createSignetServer({
    dbPath,
    keysPath,
    concordiumKeysPath: null,
    origin: "https://bot.fableim.lol",
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const addr = app.server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await app.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("1. GET /.well-known/agent.json serves valid ERC-8004 + CIS-8004 Agent Card with SHA-256 header", async () => {
  const res = await fetch(`${baseUrl}/.well-known/agent.json`);
  assert.equal(res.status, 200);
  const headerHash = res.headers.get("x-agent-card-sha256");
  assert.ok(headerHash && headerHash.length === 64);
  const text = await res.text();
  const computed = crypto.createHash("sha256").update(text, "utf8").digest("hex");
  assert.equal(computed, headerHash);
  const card = JSON.parse(text);
  assert.equal(card.concordium.contracts.cis8004, "<12802,0>");
  assert.equal(card.concordium.contracts.cis8, "<12801,0>");
  assert.equal(card.x402.scheme, "exact");
  assert.equal(card.x402.sponsored, true);
});

test("2. GET /api/concordium/telemetry reads REAL live Concordium Testnet block, CIS-8004, CIS-8 & PLTs", async () => {
  const res = await fetch(`${baseUrl}/api/concordium/telemetry?force=1`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.live, true);
  assert.ok(data.latestBlock.height > 50_000_000, "Expected live testnet block height > 50M");
  assert.ok(data.contracts.cis8004.registeredAgents > 1000, "Expected live CIS-8004 registered agents > 1000");
  assert.ok(data.plts.totalCount >= 10, "Expected live Protocol-Level Tokens");
  assert.ok(data.identityLayer.providerCount >= 1, "Expected live testnet Identity Providers");
});

test("3. POST /api/concordium/inspect-agent verifies live CIS-8004 <12802,0> token 5a00000000000000", async () => {
  const res = await fetch(`${baseUrl}/api/concordium/inspect-agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tokenId: "5a00000000000000" }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.found, true);
  assert.equal(data.contract, "<12802,0>");
  assert.ok(data.onChainChecksum.length === 64);
  assert.ok(data.metadataUrl.startsWith("https://"));
  assert.ok(data.auditEntry.entryHash.length === 64);
});

test("4. POST /api/trust-gate/verify allows Verified by Concordium EVM agent and deterministically rejects revoked/unverified agents", async () => {
  const okRes = await fetch(`${baseUrl}/api/trust-gate/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId: "verified-evm-agent" }),
  });
  const ok = await okRes.json();
  assert.equal(ok.verdict, "ALLOW");
  assert.equal(ok.allowed, true);
  assert.equal(ok.proof.signatureVerified, true);
  assert.equal(ok.privacyMode, "ZERO_KNOWLEDGE_NO_PII");

  const revRes = await fetch(`${baseUrl}/api/trust-gate/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId: "revoked-badge-agent" }),
  });
  const rev = await revRes.json();
  assert.equal(rev.verdict, "DENY");
  assert.equal(rev.reasonCode, "ZK_CREDENTIAL_REVOKED");

  const anonRes = await fetch(`${baseUrl}/api/trust-gate/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId: "unverified-anon-agent" }),
  });
  const anon = await anonRes.json();
  assert.equal(anon.verdict, "DENY");
  assert.equal(anon.reasonCode, "MISSING_CONCORDIUM_WEB3_ID");
});

test("5. Full HTTP 402 x402 Sponsored PLT handshake: 402 -> Ed25519 sign -> 200 OK -> 409 replay blocked", async () => {
  // Step 1: Unpaid call returns real HTTP 402
  const r1 = await fetch(`${baseUrl}/api/x402/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ serviceId: "plt-compliance-quote", agentProfileId: "verified-evm-agent" }),
  });
  assert.equal(r1.status, 402);
  const payReqHeader = r1.headers.get("payment-required");
  assert.ok(payReqHeader, "Expected PAYMENT-REQUIRED header on HTTP 402");
  const d1 = await r1.json();
  assert.ok(d1.challengeId);
  assert.equal(d1.accepts[0].scheme, "exact");
  assert.equal(d1.accepts[0].extra.sponsored, true);

  // Step 2: Sign partially-signed sponsored payload
  const r2 = await fetch(`${baseUrl}/api/x402/sign-demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challengeId: d1.challengeId }),
  });
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.headerName, "X-PAYMENT");

  // Step 3: Retry with X-PAYMENT -> HTTP 200 OK + PAYMENT-RESPONSE + live deliverable
  const r3 = await fetch(`${baseUrl}/api/x402/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-PAYMENT": d2.headerValue },
    body: JSON.stringify({ serviceId: "plt-compliance-quote", agentProfileId: "verified-evm-agent" }),
  });
  assert.equal(r3.status, 200);
  assert.ok(r3.headers.get("payment-response"), "Expected PAYMENT-RESPONSE header");
  const d3 = await r3.json();
  assert.equal(d3.settled, true);
  assert.equal(d3.settlementReceipt.senderSignatureVerified, true);
  assert.equal(d3.settlementReceipt.gasPaidByAgentCcd, "0.000000");
  assert.equal(d3.deliverable.deliverableType, "CONCORDIUM_PLT_COMPLIANCE_QUOTE");

  // Step 4: Replay attack with same X-PAYMENT must be rejected (409)
  const r4 = await fetch(`${baseUrl}/api/x402/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-PAYMENT": d2.headerValue },
    body: JSON.stringify({ serviceId: "plt-compliance-quote", agentProfileId: "verified-evm-agent" }),
  });
  assert.equal(r4.status, 409);

  // Step 5: Revoked agent blocked with 403 before payment
  const r5 = await fetch(`${baseUrl}/api/x402/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ serviceId: "plt-compliance-quote", agentProfileId: "revoked-badge-agent" }),
  });
  assert.equal(r5.status, 403);
});

test("6. POST /mcp JSON-RPC 2.0 initialize, tools/list, tools/call and EU AI Act Art. 12 ledger verify", async () => {
  const initRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  const init = await initRes.json();
  assert.equal(init.result.serverInfo.name, "signet-concordium-mcp");

  const listRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  const list = await listRes.json();
  assert.equal(list.result.tools.length, 6);

  const callRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "verify_audit_ledger", arguments: {} },
    }),
  });
  const call = await callRes.json();
  assert.equal(call.result.isError, false);
  assert.equal(call.result.structuredContent.valid, true);

  const exportRes = await fetch(`${baseUrl}/api/ledger/export`);
  assert.equal(exportRes.status, 200);
  const bundle = await exportRes.json();
  assert.equal(bundle.verification.valid, true);
  assert.ok(bundle.entries.length >= 6);
});
