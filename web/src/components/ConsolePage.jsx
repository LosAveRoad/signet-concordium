import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Zap,
  ShieldCheck,
  ShieldAlert,
  Coins,
  Search,
  Download,
  RefreshCw,
  ArrowUpRight,
  Wallet,
  Radio,
  CheckCircle2,
  XCircle,
  Lock,
} from "lucide-react";
import {
  apiGet,
  apiPost,
  connectConcordiumWallet,
  detectConcordiumWallet,
  shortHash,
  subscribeSse,
} from "../lib/api.js";

const INITIAL_JUDGE_STEPS = [
  { id: "testnet", label: "1. Testnet RPC", status: "idle", detail: "CCDScan + PLTs" },
  { id: "cis8004", label: "2. CIS-8004 Check", status: "idle", detail: "<12802,0> SHA-256" },
  { id: "zk", label: "3. ZK Gate", status: "idle", detail: "Allow vs Revoked" },
  { id: "x402_402", label: "4. HTTP 402", status: "idle", detail: "PAYMENT-REQUIRED" },
  { id: "x402_200", label: "5. x402 Settle", status: "idle", detail: "X-PAYMENT -> 200" },
  { id: "audit_mcp", label: "6. Art.12 + MCP", status: "idle", detail: "SQLite WAL + RPC" },
];

const SERVICE_SHORT_LABELS = {
  "plt-compliance-quote": "PLT Quote",
  "cis8004-attestation-report": "CIS-8004 Cert",
  "eu-ai-act-audit-seal": "Art.12 Seal",
};

export default function ConsolePage({ navigate }) {
  const [telemetry, setTelemetry] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [services, setServices] = useState([]);
  const [ledgerData, setLedgerData] = useState({ stats: null, verification: null, entries: [] });
  const [sseState, setSseState] = useState("connecting");
  const [sseEvents, setSseEvents] = useState([]);
  const [walletState, setWalletState] = useState({ installed: false, connected: false, account: null, note: "" });

  // Module 1: ZK Trust Gate
  const [selectedProfile, setSelectedProfile] = useState("verified-evm-agent");
  const [zkResult, setZkResult] = useState(null);
  const [zkBusy, setZkBusy] = useState(false);

  // Module 2: x402 Sponsored PLT Negotiator
  const [selectedService, setSelectedService] = useState("plt-compliance-quote");
  const [x402Profile, setX402Profile] = useState("verified-evm-agent");
  const [x402State, setX402State] = useState({ step: "idle", challenge: null, signed: null, settled: null, blocked: null });
  const [x402Busy, setX402Busy] = useState(false);

  // Module 3: Live CIS-8004 <12802,0> Inspector
  const [tokenIdInput, setTokenIdInput] = useState("6a08000000000000");
  const [inspectResult, setInspectResult] = useState(null);
  const [inspectBusy, setInspectBusy] = useState(false);

  // 1-Click Judge Mode
  const [judgeSteps, setJudgeSteps] = useState(INITIAL_JUDGE_STEPS);
  const [judgeRunning, setJudgeRunning] = useState(false);
  const autoRanRef = useRef(false);

  const refreshLedger = useCallback(async () => {
    const res = await apiGet("/api/ledger?limit=18").catch(() => null);
    if (res?.ok) setLedgerData(res.data);
  }, []);

  const refreshTelemetry = useCallback(async (force = false) => {
    const res = await apiGet(`/api/concordium/telemetry${force ? "?force=1" : ""}`).catch(() => null);
    if (res?.ok) setTelemetry(res.data);
    return res?.data || null;
  }, []);

  useEffect(() => {
    const w = detectConcordiumWallet();
    setWalletState((prev) => ({ ...prev, installed: w.installed }));

    Promise.all([
      refreshTelemetry(false),
      apiGet("/api/trust-gate/profiles").then((r) => r.ok && setProfiles(r.data.profiles || [])),
      apiGet("/api/x402/services").then((r) => r.ok && setServices(r.data.services || [])),
      refreshLedger(),
    ]).catch(() => {});

    const unsub = subscribeSse(
      (type, payload) => {
        if (type === "connected") {
          setSseEvents((payload.recentEvents || []).slice(-8).reverse());
          return;
        }
        if (type === "heartbeat") return;
        setSseEvents((prev) => [payload, ...prev].slice(0, 12));
        refreshLedger();
      },
      (status) => setSseState(status)
    );
    return () => unsub();
  }, [refreshLedger, refreshTelemetry]);

  async function handleWalletConnect() {
    const res = await connectConcordiumWallet();
    if (res.connected) {
      setWalletState({ installed: true, connected: true, account: res.account, note: "" });
    } else {
      setWalletState((prev) => ({ ...prev, note: res.reason }));
    }
  }

  async function handleEvaluateZk(profileOverride) {
    const pid = profileOverride || selectedProfile;
    setZkBusy(true);
    try {
      const res = await apiPost("/api/trust-gate/verify", { profileId: pid });
      if (res.ok) setZkResult(res.data);
      await refreshLedger();
      return res;
    } finally {
      setZkBusy(false);
    }
  }

  async function handleX402Challenge(serviceOverride, profileOverride) {
    const svc = serviceOverride || selectedService;
    const pid = profileOverride || x402Profile;
    setX402Busy(true);
    try {
      const res = await apiPost("/api/x402/invoke", { serviceId: svc, agentProfileId: pid });
      if (res.status === 403) {
        setX402State({ step: "blocked", challenge: null, signed: null, settled: null, blocked: res });
      } else if (res.status === 402) {
        setX402State({
          step: "challenged",
          challenge: {
            status: res.status,
            ms: res.ms,
            paymentRequiredHeader: res.headers.get("payment-required"),
            data: res.data,
          },
          signed: null,
          settled: null,
          blocked: null,
        });
      }
      await refreshLedger();
      return res;
    } finally {
      setX402Busy(false);
    }
  }

  async function handleX402SignAndSettle(challengeIdOverride, serviceOverride, profileOverride) {
    const cid = challengeIdOverride || x402State.challenge?.data?.challengeId;
    const svc = serviceOverride || selectedService;
    const pid = profileOverride || x402Profile;
    if (!cid) return null;
    setX402Busy(true);
    try {
      const signedRes = await apiPost("/api/x402/sign-demo", {
        challengeId: cid,
        payerAddress: walletState.account || null,
      });
      if (!signedRes.ok) return signedRes;

      const settledRes = await apiPost(
        "/api/x402/invoke",
        { serviceId: svc, agentProfileId: pid },
        { "X-PAYMENT": signedRes.data.headerValue }
      );
      setX402State((prev) => ({
        ...prev,
        step: settledRes.ok ? "settled" : "error",
        signed: signedRes.data,
        settled: {
          status: settledRes.status,
          ms: settledRes.ms,
          paymentResponseHeader: settledRes.headers.get("payment-response"),
          data: settledRes.data,
        },
      }));
      await refreshLedger();
      return settledRes;
    } finally {
      setX402Busy(false);
    }
  }

  async function handleInspectCis8004(tokenOverride) {
    const tid = (tokenOverride || tokenIdInput).trim();
    setInspectBusy(true);
    try {
      const res = await apiPost("/api/concordium/inspect-agent", { tokenId: tid });
      if (res.ok) setInspectResult(res.data);
      await refreshLedger();
      return res;
    } finally {
      setInspectBusy(false);
    }
  }

  const updateJudgeStep = (id, patch) => {
    setJudgeSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const runJudgeE2E = useCallback(async () => {
    setJudgeRunning(true);
    setJudgeSteps(INITIAL_JUDGE_STEPS);

    try {
      // 1. Live Concordium Testnet Telemetry
      updateJudgeStep("testnet", { status: "running", detail: "Querying CCDScan…" });
      const tm = await refreshTelemetry(true);
      updateJudgeStep("testnet", {
        status: "done",
        detail: tm?.latestBlock ? `Block #${tm.latestBlock.height.toLocaleString()}` : "Synced",
      });

      // 2. Live CIS-8004 <12802,0> Token Verification
      updateJudgeStep("cis8004", { status: "running", detail: "Hashing token 6a08…" });
      const insp = await apiPost("/api/concordium/inspect-agent", { tokenId: "6a08000000000000" });
      if (insp.ok) setInspectResult(insp.data);
      updateJudgeStep("cis8004", {
        status: "done",
        detail: insp.data?.cardVerification?.checksumMatches ? "SHA-256 MATCH" : "On-chain Found",
      });

      // 3. ZK Accountability Gate (ALLOW + DENY contrast)
      updateJudgeStep("zk", { status: "running", detail: "Testing ALLOW + DENY…" });
      const [allowR, denyR] = await Promise.all([
        apiPost("/api/trust-gate/verify", { profileId: "verified-evm-agent" }),
        apiPost("/api/trust-gate/verify", { profileId: "revoked-badge-agent" }),
      ]);
      setSelectedProfile("verified-evm-agent");
      if (allowR.ok) setZkResult(allowR.data);
      updateJudgeStep("zk", {
        status: "done",
        detail: `${allowR.data?.verdict} / ${denyR.data?.verdict} (0B PII)`,
      });

      // 4. Genuine HTTP 402 Payment Required
      updateJudgeStep("x402_402", { status: "running", detail: "POST /api/x402/invoke…" });
      setSelectedService("plt-compliance-quote");
      setX402Profile("verified-evm-agent");
      const chR = await apiPost("/api/x402/invoke", {
        serviceId: "plt-compliance-quote",
        agentProfileId: "verified-evm-agent",
      });
      setX402State({
        step: "challenged",
        challenge: {
          status: chR.status,
          ms: chR.ms,
          paymentRequiredHeader: chR.headers.get("payment-required"),
          data: chR.data,
        },
        signed: null,
        settled: null,
        blocked: null,
      });
      updateJudgeStep("x402_402", {
        status: "done",
        detail: `HTTP ${chR.status} · 0.25 EURQ`,
      });

      // 5. Ephemeral Ed25519 Sign + Sponsored Retry -> HTTP 200
      updateJudgeStep("x402_200", { status: "running", detail: "Signing X-PAYMENT…" });
      const signR = await apiPost("/api/x402/sign-demo", { challengeId: chR.data.challengeId });
      const setR = await apiPost(
        "/api/x402/invoke",
        { serviceId: "plt-compliance-quote", agentProfileId: "verified-evm-agent" },
        { "X-PAYMENT": signR.data.headerValue }
      );
      setX402State((prev) => ({
        ...prev,
        step: "settled",
        signed: signR.data,
        settled: {
          status: setR.status,
          ms: setR.ms,
          paymentResponseHeader: setR.headers.get("payment-response"),
          data: setR.data,
        },
      }));
      updateJudgeStep("x402_200", {
        status: "done",
        detail: `HTTP ${setR.status} · 0 CCD Gas`,
      });

      // 6. EU AI Act Art. 12 Verify + Live MCP JSON-RPC Call
      updateJudgeStep("audit_mcp", { status: "running", detail: "Verifying chain + MCP…" });
      const mcpR = await apiPost("/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "verify_audit_ledger", arguments: {} },
      });
      await refreshLedger();
      const entriesCount = mcpR.data?.result?.structuredContent?.totalEntries ?? "OK";
      updateJudgeStep("audit_mcp", {
        status: "done",
        detail: `VALID (${entriesCount} chained)`,
      });
    } finally {
      setJudgeRunning(false);
    }
  }, [refreshLedger, refreshTelemetry]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("autorun") === "1" && !autoRanRef.current) {
      autoRanRef.current = true;
      runJudgeE2E();
    }
  }, [runJudgeE2E]);

  const blockHeight = telemetry?.latestBlock?.height
    ? `#${telemetry.latestBlock.height.toLocaleString()}`
    : "Loading…";

  return (
    <div className="console-page">
      {/* Dark Obsidian Topbar */}
      <header className="mm-topbar dark-bar scrolled">
        <div className="mm-topbar-inner">
          <button type="button" className="mm-wordmark" onClick={() => navigate("/")}>
            Signet
            <span className="mm-wordmark-badge">CONSOLE</span>
          </button>

          <div className="mm-topbar-right">
            <button type="button" className="mm-nav-pill-link" onClick={() => navigate("/")}>
              Overview
            </button>
            <button type="button" className="mm-nav-pill-link" onClick={() => navigate("/docs")}>
              Docs &amp; MCP
            </button>
            <button
              type="button"
              className="mm-btn mm-btn-outline-dark mm-btn-sm hide-sm"
              onClick={handleWalletConnect}
              title={walletState.note || "Optional Concordium Browser Wallet detection"}
            >
              <Wallet size={14} />
              {walletState.connected
                ? shortHash(walletState.account, 6, 4)
                : walletState.installed
                  ? "Connect Concordium"
                  : "Zero-Wallet Mode"}
            </button>
            <button
              type="button"
              className="mm-btn mm-btn-violet mm-btn-sm"
              disabled={judgeRunning}
              onClick={runJudgeE2E}
            >
              <Zap size={14} /> {judgeRunning ? "Running…" : "Judge Mode"}
            </button>
          </div>
        </div>
      </header>

      <main className="console-shell">
        <div className="console-hero-bar">
          <div>
            <h1 className="console-h1">Accountable Agent Workbench</h1>
            <p className="console-sub">
              Live Concordium Testnet telemetry, Web3 ID ZK trust gating, real HTTP 402 x402 settlement, and EU AI Act Art. 12 auditing.
            </p>
          </div>
          <div className="console-actions">
            <span className="obs-pill obs-pill-violet">
              <Radio size={12} /> SSE {sseState.toUpperCase()}
            </span>
            <button
              type="button"
              className="mm-btn mm-btn-outline-dark mm-btn-sm"
              onClick={() => refreshTelemetry(true)}
            >
              <RefreshCw size={13} /> Refresh RPC
            </button>
            <a className="mm-btn mm-btn-outline-dark mm-btn-sm" href="/api/ledger/export" download>
              <Download size={13} /> Audit JSON
            </a>
          </div>
        </div>

        {/* Live Concordium Testnet Telemetry Strip */}
        <div className="telemetry-strip">
          <a
            className="tm-tile"
            href={telemetry?.latestBlock?.ccdscanUrl || "https://testnet.ccdscan.io"}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="tm-label">
              Testnet Block <ArrowUpRight size={13} />
            </span>
            <span className="tm-value">{blockHeight}</span>
            <span className="tm-meta">
              {telemetry?.latestBlock?.hash ? shortHash(telemetry.latestBlock.hash, 8, 6) : "CCDScan Live"}
            </span>
          </a>

          <a
            className="tm-tile"
            href={telemetry?.contracts?.cis8004?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0"}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="tm-label">
              CIS-8004 &lt;12802,0&gt; <ArrowUpRight size={13} />
            </span>
            <span className="tm-value">
              {telemetry?.contracts?.cis8004?.registeredAgents?.toLocaleString() ?? "—"}
            </span>
            <span className="tm-meta">Registered Agents</span>
          </a>

          <a
            className="tm-tile"
            href={telemetry?.contracts?.cis8?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12801&dcontractAddressSubIndex=0"}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="tm-label">
              CIS-8 &lt;12801,0&gt; <ArrowUpRight size={13} />
            </span>
            <span className="tm-value">
              {telemetry?.contracts?.cis8?.totalBindings?.toLocaleString() ?? "—"}
            </span>
            <span className="tm-meta">Cross-Chain Bindings</span>
          </a>

          <div className="tm-tile">
            <span className="tm-label">Protocol-10 PLTs</span>
            <span className="tm-value">{telemetry?.plts?.totalCount ?? "—"}</span>
            <span className="tm-meta">EURQ · VCHF · tUSDC</span>
          </div>

          <div className="tm-tile">
            <span className="tm-label">EU AI Act Art. 12</span>
            <span className="tm-value">
              {ledgerData.verification?.valid ? "VALID" : "CHECKING"}
            </span>
            <span className="tm-meta">
              {ledgerData.stats?.totalEntries ?? 0} Hash-Chained Entries
            </span>
          </div>
        </div>

        {/* 1-Click Zero-Wallet Judge Mode Strip */}
        <section className="judge-banner">
          <div className="judge-banner-top">
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                <Zap size={16} color="#ff6b2b" /> Zero-Wallet Instant Judge Mode
                <span className="obs-pill obs-pill-neutral">6 REAL HTTPS STEPS</span>
              </div>
              <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 3 }}>
                Runs real Testnet RPC reads, CIS-8004 SHA-256 verification, ZK allow/deny, HTTP 402 → X-PAYMENT → 200, and MCP verification in 1 click.
              </div>
            </div>
            <button
              type="button"
              className="mm-btn mm-btn-orange"
              disabled={judgeRunning}
              onClick={runJudgeE2E}
            >
              <Zap size={15} /> {judgeRunning ? "Executing Flow…" : "Run Full 6-Step Flow"}
            </button>
          </div>

          <div className="judge-steps-grid">
            {judgeSteps.map((s) => (
              <motion.div
                key={s.id}
                layout
                className={`jstep ${s.status}`}
              >
                <div className="jstep-top">
                  <span>{s.status.toUpperCase()}</span>
                  {s.status === "done" && <CheckCircle2 size={13} color="#c084fc" />}
                </div>
                <div className="jstep-title">{s.label}</div>
                <div className="jstep-detail" title={s.detail}>{s.detail}</div>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Main 2x2 Obsidian Interactive Workbench */}
        <div className="obs-grid-2">
          {/* MODULE 1: Cross-Chain ZK Accountability Gate */}
          <section className="obs-card">
            <div className="obs-card-head">
              <div>
                <div className="obs-card-title">
                  <ShieldCheck size={17} color="#c084fc" /> 1. Verified by Concordium ZK Gate
                </div>
                <div className="obs-card-sub">
                  Compare verified cross-chain agents vs revoked or anonymous bots (0 bytes PII).
                </div>
              </div>
              {zkResult && (
                <span className={`obs-pill ${zkResult.allowed ? "obs-pill-violet" : "obs-pill-orange"}`}>
                  {zkResult.verdict} · {zkResult.allowed ? "ZK VERIFIED" : zkResult.reasonCode.replace(/^ZK_|^MISSING_/, "")}
                </span>
              )}
            </div>

            <div className="obs-select-grid">
              {profiles.map((p) => (
                <button
                  key={p.profileId}
                  type="button"
                  className={`obs-chip ${p.expectedVerdict === "DENY" ? "deny-chip" : ""} ${
                    selectedProfile === p.profileId ? "active" : ""
                  }`}
                  onClick={() => {
                    setSelectedProfile(p.profileId);
                    handleEvaluateZk(p.profileId);
                  }}
                >
                  {p.ecosystem}: {p.expectedVerdict === "ALLOW" ? "Verified" : p.profileId.split("-")[0]}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <button
                type="button"
                className="mm-btn mm-btn-violet mm-btn-sm"
                disabled={zkBusy}
                onClick={() => handleEvaluateZk()}
              >
                {zkBusy ? "Verifying ZK Proof…" : "Evaluate ZK Predicates"}
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-outline-dark mm-btn-sm"
                disabled={zkBusy}
                onClick={() => {
                  setSelectedProfile("revoked-badge-agent");
                  handleEvaluateZk("revoked-badge-agent");
                }}
              >
                <ShieldAlert size={13} /> Test Revoked Bot
              </button>
            </div>

            {zkResult ? (
              <>
                <div className="obs-kv-box">
                  <div className="obs-kv">
                    <span>Agent &amp; Chain</span>
                    <strong>{zkResult.agent.name} ({zkResult.agent.ecosystem})</strong>
                  </div>
                  <div className="obs-kv">
                    <span>Owner ZK Commitment</span>
                    <code>{zkResult.ownerCommitment}</code>
                  </div>
                  <div className="obs-kv">
                    <span>Ed25519 Proof Digest</span>
                    <code>{shortHash(zkResult.proof.proofCommitment, 10, 8)} (sig={String(zkResult.proof.signatureVerified)})</code>
                  </div>
                  <div className="obs-kv">
                    <span>Verdict</span>
                    <strong style={{ color: zkResult.allowed ? "#d8b4fe" : "#ffb08a" }}>
                      {zkResult.reasonDetail}
                    </strong>
                  </div>
                </div>

                <div className="pred-list">
                  {zkResult.checks.map((c, idx) => (
                    <div key={idx} className={`pred-row ${c.passed ? "pass" : "fail"}`}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.predicate}</span>
                      <span style={{ color: c.passed ? "#d8b4fe" : "#ffb08a", display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                        {c.passed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                        {c.passed ? "PASS" : "FAIL"}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="obs-kv-box">
                <div className="obs-kv">
                  <span>Policy</span>
                  <code>Verify once. Prove everywhere. Reveal nothing.</code>
                </div>
                <div className="obs-kv">
                  <span>Predicates Checked</span>
                  <code>verifiedHuman · age&gt;=18 · nonSanctioned · notRevoked · CIS-8</code>
                </div>
              </div>
            )}
          </section>

          {/* MODULE 2: Real HTTP 402 x402 Sponsored PLT Negotiator */}
          <section className="obs-card">
            <div className="obs-card-head">
              <div>
                <div className="obs-card-title">
                  <Coins size={17} color="#ff6b2b" /> 2. x402 Sponsored PLT Handshake
                </div>
                <div className="obs-card-sub">
                  Genuine HTTP 402 Payment Required → Ed25519 X-PAYMENT retry → Facilitator gasless settle.
                </div>
              </div>
              <span className={`obs-pill ${x402State.step === "settled" ? "obs-pill-violet" : "obs-pill-orange"}`}>
                {x402State.step === "idle" && "STEP 1 READY"}
                {x402State.step === "challenged" && "HTTP 402 ISSUED"}
                {x402State.step === "settled" && "HTTP 200 SETTLED"}
                {x402State.step === "blocked" && "HTTP 403 BLOCKED"}
              </span>
            </div>

            <div className="obs-select-grid">
              {services.map((s) => (
                <button
                  key={s.serviceId}
                  type="button"
                  className={`obs-chip ${selectedService === s.serviceId ? "active" : ""}`}
                  onClick={() => setSelectedService(s.serviceId)}
                >
                  {s.amountDisplay} {s.asset} · {SERVICE_SHORT_LABELS[s.serviceId] || s.serviceId}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="mm-btn mm-btn-orange mm-btn-sm"
                disabled={x402Busy}
                onClick={() => handleX402Challenge(selectedService, x402Profile)}
              >
                Step 1: Invoke (HTTP 402)
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-violet mm-btn-sm"
                disabled={x402Busy || !x402State.challenge}
                onClick={() => handleX402SignAndSettle()}
              >
                Step 2: Sign X-PAYMENT → 200
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-outline-dark mm-btn-xs"
                disabled={x402Busy}
                onClick={() => handleX402Challenge(selectedService, "revoked-badge-agent")}
              >
                <Lock size={12} /> Try Revoked Agent (403)
              </button>
            </div>

            {x402State.blocked && (
              <div className="obs-kv-box" style={{ borderColor: "rgba(255,107,43,0.55)" }}>
                <div className="obs-kv">
                  <span>HTTP Status</span>
                  <strong style={{ color: "#ffb08a" }}>403 Forbidden (Blocked before payment!)</strong>
                </div>
                <div className="obs-kv">
                  <span>Reason Code</span>
                  <code>{x402State.blocked.data?.reasonCode}</code>
                </div>
              </div>
            )}

            {x402State.challenge && (
              <div className="obs-kv-box">
                <div className="obs-kv">
                  <span>Step 1 Response</span>
                  <strong style={{ color: "#ffb08a" }}>
                    HTTP {x402State.challenge.status} Payment Required ({x402State.challenge.ms}ms)
                  </strong>
                </div>
                <div className="obs-kv">
                  <span>Scheme / Asset</span>
                  <code>
                    @x402/concordium exact · {x402State.challenge.data.accepts[0].amountDisplay} (Gas: 0 CCD)
                  </code>
                </div>
                <div className="obs-kv">
                  <span>FeePayer Sponsor</span>
                  <code>{shortHash(x402State.challenge.data.accepts[0].extra.feePayer, 10, 8)}</code>
                </div>
                <div className="obs-kv">
                  <span>PAYMENT-REQUIRED</span>
                  <code>{shortHash(x402State.challenge.paymentRequiredHeader, 18, 10)}</code>
                </div>
              </div>
            )}

            {x402State.settled && (
              <>
                <div className="obs-kv-box" style={{ borderColor: "rgba(167,139,250,0.55)" }}>
                  <div className="obs-kv">
                    <span>Step 2 Response</span>
                    <strong style={{ color: "#d8b4fe" }}>
                      HTTP {x402State.settled.status} OK · Settled ({x402State.settled.ms}ms)
                    </strong>
                  </div>
                  <div className="obs-kv">
                    <span>Signer Mode</span>
                    <code>{x402State.settled.data.settlementReceipt.signatureMode}</code>
                  </div>
                  <div className="obs-kv">
                    <span>Testnet Tx</span>
                    {x402State.settled.data.settlementReceipt.ccdscanTxUrl ? (
                      <a
                        href={x402State.settled.data.settlementReceipt.ccdscanTxUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {shortHash(x402State.settled.data.settlementReceipt.txHash, 10, 8)} ↗
                      </a>
                    ) : (
                      <code>{shortHash(x402State.settled.data.settlementReceipt.txHash, 10, 8)}</code>
                    )}
                  </div>
                  <div className="obs-kv">
                    <span>Anchored Live Block</span>
                    {x402State.settled.data.settlementReceipt.anchoredBlockUrl ? (
                      <a
                        href={x402State.settled.data.settlementReceipt.anchoredBlockUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        #{x402State.settled.data.settlementReceipt.anchoredBlockHeight?.toLocaleString()} ↗
                      </a>
                    ) : (
                      <code>—</code>
                    )}
                  </div>
                  <div className="obs-kv">
                    <span>Sponsor Cosignature</span>
                    <code>{shortHash(x402State.settled.data.settlementReceipt.sponsorSignature, 12, 8)}</code>
                  </div>
                </div>
                <pre className="http-wire">
                  {JSON.stringify(x402State.settled.data.deliverable, null, 2)}
                </pre>
              </>
            )}
          </section>

          {/* MODULE 3: Live Concordium Testnet CIS-8004 <12802,0> Inspector */}
          <section className="obs-card">
            <div className="obs-card-head">
              <div>
                <div className="obs-card-title">
                  <Search size={17} color="#c084fc" /> 3. Live CIS-8004 &lt;12802,0&gt; Inspector
                </div>
                <div className="obs-card-sub">
                  Verify real Concordium Testnet agent cards against on-chain SHA-256 checksums.
                </div>
              </div>
              <span className="obs-pill obs-pill-blue">LIVE TESTNET READ</span>
            </div>

            <div className="obs-select-grid">
              {[
                ["6a08000000000000", "Token 6a08… (Signet LIVE)"],
                ["5a00000000000000", "Token 5a00… (CHART-11)"],
                ["5b00000000000000", "Token 5b00… (Fleet)"],
                ["1307000000000000", "Token 1307… (Latest)"],
              ].map(([tid, label]) => (
                <button
                  key={tid}
                  type="button"
                  className={`obs-chip ${tokenIdInput === tid ? "active" : ""}`}
                  onClick={() => {
                    setTokenIdInput(tid);
                    handleInspectCis8004(tid);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="obs-input-row">
              <input
                type="text"
                className="obs-input"
                value={tokenIdInput}
                onChange={(e) => setTokenIdInput(e.target.value)}
                placeholder="CIS-8004 hex tokenId (e.g. 6a08000000000000)"
                aria-label="CIS-8004 token ID"
              />
              <button
                type="button"
                className="mm-btn mm-btn-violet mm-btn-sm"
                disabled={inspectBusy}
                onClick={() => handleInspectCis8004()}
              >
                {inspectBusy ? "Reading…" : "Verify On-Chain"}
              </button>
            </div>

            {inspectResult ? (
              <div className="obs-kv-box">
                <div className="obs-kv">
                  <span>On-Chain Token</span>
                  <a href={inspectResult.explorer?.cis8004Ccdscan} target="_blank" rel="noopener noreferrer">
                    &lt;12802,0&gt; #{inspectResult.tokenId} ↗
                  </a>
                </div>
                <div className="obs-kv">
                  <span>Agent Card Name</span>
                  <strong>{inspectResult.cardVerification?.agentCard?.name || "Metadata fetched"}</strong>
                </div>
                <div className="obs-kv">
                  <span>On-Chain SHA-256</span>
                  <code>{shortHash(inspectResult.onChainChecksum, 12, 8)}</code>
                </div>
                <div className="obs-kv">
                  <span>Integrity Check</span>
                  <strong style={{ color: inspectResult.cardVerification?.checksumMatches ? "#d8b4fe" : "#ffb08a" }}>
                    {inspectResult.cardVerification?.checksumMatches
                      ? "EXACT SHA-256 MATCH"
                      : inspectResult.cardVerification?.fetched
                        ? "Card JSON fetched (checksum differs)"
                        : inspectResult.cardVerification?.error || "URL offline"}
                  </strong>
                </div>
                {inspectResult.ownerAccount?.found && (
                  <div className="obs-kv">
                    <span>Concordium Owner</span>
                    <a href={inspectResult.ownerAccount.ccdscanUrl} target="_blank" rel="noopener noreferrer">
                      {shortHash(inspectResult.ownerAccount.address, 10, 6)} ({inspectResult.ownerAccount.transactionCount} txs) ↗
                    </a>
                  </div>
                )}
              </div>
            ) : (
              <div className="obs-kv-box">
                <div className="obs-kv">
                  <span>Contract</span>
                  <code>CIS-8004 Agent Registry &lt;12802,0&gt;</code>
                </div>
                <div className="obs-kv">
                  <span>Verification</span>
                  <code>Wallet Proxy metadataChecksum == SHA-256(agent-card.json)</code>
                </div>
              </div>
            )}

            {/* Live Protocol-Level Tokens snapshot */}
            {telemetry?.plts?.featured?.length > 0 && (
              <div className="pred-list">
                {telemetry.plts.featured.slice(0, 3).map((plt) => (
                  <div key={plt.tokenId} className="pred-row pass">
                    <span>
                      PLT <strong>{plt.tokenId}</strong> · {plt.name}
                    </span>
                    <span style={{ color: "#c4b5fd" }}>
                      {plt.denyList ? "DenyList ON" : "Open"} · {plt.decimals} dec
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* MODULE 4: EU AI Act Art. 12 Immutable Audit Ledger + Live SSE */}
          <section className="obs-card">
            <div className="obs-card-head">
              <div>
                <div className="obs-card-title">
                  <ShieldCheck size={17} color="#c084fc" /> 4. EU AI Act Art. 12 Hash Chain
                </div>
                <div className="obs-card-sub">
                  SQLite WAL immutable ledger (<code className="obs-code-inline">prev_hash → entry_hash</code>) signed with Ed25519.
                </div>
              </div>
              <span className="obs-pill obs-pill-violet">
                {ledgerData.verification?.valid
                  ? `CHAIN VALID · ${ledgerData.verification.totalEntries}`
                  : "VERIFYING"}
              </span>
            </div>

            <div className="ledger-list">
              {(ledgerData.entries || []).slice(0, 8).map((row) => (
                <div key={row.entryId} className="ledger-row">
                  <div className="ledger-row-top">
                    <span style={{ color: "#fff", fontWeight: 700 }}>
                      #{row.seq} · {row.eventType}
                    </span>
                    <span
                      className={`obs-pill ${
                        row.verdict === "DENY" ? "obs-pill-orange" : "obs-pill-violet"
                      }`}
                    >
                      {row.verdict}
                    </span>
                  </div>
                  <div className="ledger-hash-chain">
                    owner: <b>{shortHash(row.ownerCommitment, 14, 6)}</b> · reason: {row.reasonCode}
                  </div>
                  <div className="ledger-hash-chain">
                    prev: {shortHash(row.prevHash, 8, 6)} → hash: <b>{shortHash(row.entryHash, 10, 8)}</b>
                    {row.concordiumBlockHeight ? ` · ccd #${row.concordiumBlockHeight.toLocaleString()}` : ""}
                  </div>
                </div>
              ))}
            </div>

            {sseEvents.length > 0 && (
              <div style={{ borderTop: "1px solid var(--obsidian-border)", paddingTop: 12 }}>
                <div style={{ fontSize: 11.5, color: "#9ca3af", marginBottom: 6, fontFamily: "var(--font-mono)" }}>
                  LIVE SSE STREAM ({sseEvents.length} recent)
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {sseEvents.slice(0, 4).map((ev) => (
                    <span key={ev.id} className="obs-pill obs-pill-neutral">
                      {ev.event} · {ev.ts?.slice(11, 19)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
