import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  ShieldCheck,
  Layers,
  Coins,
  Terminal,
  FileCheck2,
  Play,
  Download,
  X,
} from "lucide-react";
import { apiGet, apiPost, shortHash } from "../lib/api.js";

const EASE = [0.16, 1, 0.3, 1];

const DOC_SECTIONS = [
  { id: "overview", title: "Overview", group: "Start", desc: "Developer hub & quick entry points" },
  { id: "architecture", title: "Architecture & Contracts", group: "Core", desc: "CIS-8004 <12802,0>, CIS-8 <12801,0>, live vs sandbox map" },
  { id: "standards", title: "ERC-8004 & Agent Card", group: "Core", desc: "Live /.well-known/agent.json with SHA-256 checksum" },
  { id: "x402", title: "x402 Sponsored PLT", group: "Core", desc: "HTTP 402 negotiation, EURQ/tUSDC Protocol-10 tokens" },
  { id: "mcp", title: "Live MCP Playground", group: "Tools", desc: "Interactive JSON-RPC 2.0 POST /mcp inspector" },
  { id: "trace", title: "EU AI Act Art. 12 Trace", group: "Tools", desc: "Live SHA-256 + Ed25519 ledger verification & export" },
];

const MCP_PRESETS = [
  {
    name: "concordium_testnet_status",
    label: "concordium_testnet_status",
    args: { forceRefresh: false },
  },
  {
    name: "verify_cis8004_agent",
    label: "verify_cis8004_agent",
    args: { tokenId: "6a08000000000000" },
  },
  {
    name: "evaluate_zk_trust_gate",
    label: "evaluate_zk_trust_gate",
    args: { profileId: "verified-evm-agent" },
  },
  {
    name: "x402_quote_payment",
    label: "x402_quote_payment",
    args: { serviceId: "plt-compliance-quote" },
  },
  {
    name: "verify_audit_ledger",
    label: "verify_audit_ledger",
    args: {},
  },
  {
    name: "inspect_concordium_account",
    label: "inspect_concordium_account",
    args: { address: "4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK" },
  },
];

export default function DocsPage({ navigate }) {
  const [theme, setTheme] = useState(() => localStorage.getItem("signet_docs_theme") || "light");
  const [section, setSection] = useState("overview");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef(null);

  // Live data
  const [telemetry, setTelemetry] = useState(null);
  const [agentCard, setAgentCard] = useState({ json: "", sha256: "" });
  const [ledger, setLedger] = useState(null);

  // Live MCP Playground state
  const [mcpMethod, setMcpMethod] = useState("tools/call");
  const [mcpTool, setMcpTool] = useState("concordium_testnet_status");
  const [mcpArgsText, setMcpArgsText] = useState(JSON.stringify({ forceRefresh: false }, null, 2));
  const [mcpResponse, setMcpResponse] = useState(null);
  const [mcpViewMode, setMcpViewMode] = useState("structured");
  const [mcpBusy, setMcpBusy] = useState(false);

  useEffect(() => {
    localStorage.setItem("signet_docs_theme", theme);
  }, [theme]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  useEffect(() => {
    apiGet("/api/concordium/telemetry").then((r) => r.ok && setTelemetry(r.data)).catch(() => {});
    fetch("/.well-known/agent.json")
      .then(async (r) => ({
        json: await r.text(),
        sha256: r.headers.get("x-agent-card-sha256") || "",
      }))
      .then(setAgentCard)
      .catch(() => {});
    apiGet("/api/ledger?limit=20").then((r) => r.ok && setLedger(r.data)).catch(() => {});
  }, []);

  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const extra = MCP_PRESETS.map((m) => ({
      id: "mcp",
      title: `MCP Tool: ${m.name}`,
      desc: "Run live in interactive JSON-RPC playground",
      preset: m,
    }));
    const all = [...DOC_SECTIONS, ...extra];
    if (!q) return all;
    return all.filter((x) => `${x.title} ${x.desc}`.toLowerCase().includes(q));
  }, [searchQuery]);

  async function runMcpCall(overrideMethod, overrideTool, overrideArgs) {
    setMcpBusy(true);
    const method = overrideMethod || mcpMethod;
    const tool = overrideTool || mcpTool;
    let payload;
    try {
      if (method === "tools/call") {
        const parsedArgs = overrideArgs !== undefined ? overrideArgs : JSON.parse(mcpArgsText || "{}");
        payload = {
          jsonrpc: "2.0",
          id: Date.now(),
          method: "tools/call",
          params: { name: tool, arguments: parsedArgs },
        };
      } else {
        payload = { jsonrpc: "2.0", id: Date.now(), method, params: {} };
      }
      const res = await apiPost("/mcp", payload);
      setMcpResponse({ status: res.status, ms: res.ms, request: payload, response: res.data });
      apiGet("/api/ledger?limit=20").then((r) => r.ok && setLedger(r.data)).catch(() => {});
    } catch (err) {
      setMcpResponse({ error: err.message });
    } finally {
      setMcpBusy(false);
    }
  }

  function openSection(next) {
    setSection(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="docs-root" data-theme={theme}>
      {/* Exact MetaMask Docs Top Announcement Bar (#eac2ff) */}
      <div className="mm-announcement">
        Concordium Testnet CIS-8004 &lt;12802,0&gt; ({telemetry?.contracts?.cis8004?.registeredAgents?.toLocaleString() ?? "1,813"} agents) ·
        <button type="button" className="mm-ann-btn" onClick={() => navigate("/console?autorun=1")}>
          Judge Mode ↗
        </button>
      </div>

      {/* Exact MetaMask Docs White Sticky Navbar */}
      <header className="mm-navbar">
        <div className="mm-navbar-inner">
          <div className="mm-navbar-left">
            <button type="button" className="mm-brand" onClick={() => openSection("overview")}>
              <span className="mm-brand-stack">
                <strong>Signet</strong>
                <strong>CCD</strong>
              </span>
            </button>
            <nav className="mm-nav-links">
              <button type="button" className={section === "overview" ? "active" : ""} onClick={() => openSection("overview")}>
                Overview
              </button>
              <button type="button" className={section === "architecture" ? "active" : ""} onClick={() => openSection("architecture")}>
                Architecture
              </button>
              <button type="button" className={section === "standards" ? "active" : ""} onClick={() => openSection("standards")}>
                CIS-8004
              </button>
              <button type="button" className={section === "x402" ? "active" : ""} onClick={() => openSection("x402")}>
                x402 PLT
              </button>
              <button type="button" className={section === "mcp" ? "active" : ""} onClick={() => openSection("mcp")}>
                MCP Playground
              </button>
              <button type="button" className={section === "trace" ? "active" : ""} onClick={() => openSection("trace")}>
                Audit Trace
              </button>
            </nav>
          </div>

          <div className="mm-navbar-right">
            <button type="button" className="mm-ext-link" onClick={() => navigate("/console")}>
              Console <ArrowUpRight size={14} />
            </button>
            <button type="button" className="mm-ext-link" onClick={() => navigate("/")}>
              Home
            </button>
            <button
              type="button"
              className="mm-theme-icon"
              aria-label="Toggle light and dark theme"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            >
              ◐
            </button>
            <button
              type="button"
              className="mm-search-trigger"
              onClick={() => setSearchOpen(true)}
            >
              <span className="mm-search-trigger-left">
                <Search size={14} />
                <span>Search docs</span>
              </span>
              <kbd className="mm-kbd">Ctrl K</kbd>
            </button>
          </div>
        </div>
      </header>

      {/* Ctrl+K Search Modal */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mm-modal-backdrop"
            onClick={() => setSearchOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="mm-search-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mm-search-modal-head">
                <Search size={16} color="var(--mm-violet)" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="mm-search-modal-input"
                  placeholder="Search standards, x402, CIS-8004, MCP tools…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <button
                  type="button"
                  style={{ background: "none", border: "none", color: "var(--mm-text-dim)", cursor: "pointer" }}
                  onClick={() => setSearchOpen(false)}
                  aria-label="Close search"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="mm-search-results">
                {searchHits.map((hit, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="mm-search-hit"
                    onClick={() => {
                      if (hit.preset) {
                        setMcpMethod("tools/call");
                        setMcpTool(hit.preset.name);
                        setMcpArgsText(JSON.stringify(hit.preset.args, null, 2));
                      }
                      openSection(hit.id);
                      setSearchOpen(false);
                      setSearchQuery("");
                    }}
                  >
                    <div>
                      <strong>{hit.title}</strong>
                      <small>{hit.desc}</small>
                    </div>
                    <ArrowRight size={14} />
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {section === "overview" ? (
          /* EXACT MetaMask Docs Homepage (ref_docs.png): Charcoal #222526 + Lavender #e9ccff Hero + 5 Clean Feature Cards */
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.32, ease: EASE }}
          >
            <section className="mm-docs-hero">
              <div className="mm-docs-hero-inner">
                <div>
                  <h1>
                    Signet
                    <br />
                    developer
                    <br />
                    documentation
                  </h1>
                  <p>
                    Standards, live Concordium Testnet proofs, x402 Sponsored PLT flows, and interactive MCP JSON-RPC tooling.
                  </p>
                </div>
                <svg className="mm-docs-hero-geo" viewBox="0 0 560 280" fill="none" aria-hidden="true">
                  <path d="M120 -10 L120 96 L390 270 L570 140" stroke="#c084fc" strokeWidth="11" strokeLinecap="square" />
                  <path d="M120 96 L285 -10" stroke="#a855f7" strokeWidth="11" strokeLinecap="square" />
                  <path d="M390 270 L390 88" stroke="#9333ea" strokeWidth="11" strokeLinecap="square" />
                  <path d="M390 88 L390 -10" stroke="#ffffff" strokeWidth="11" strokeLinecap="square" />
                </svg>
              </div>
            </section>

            <section className="mm-home-section">
              <div className="mm-home-wrap">
                <h2 className="mm-home-heading">What do you want to explore?</h2>

                <div className="mm-feature-grid-3">
                  <motion.button
                    type="button"
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mm-fcard"
                    onClick={() => openSection("architecture")}
                  >
                    <div className="mm-fcard-geo" aria-hidden="true" />
                    <div className="mm-fcard-head">
                      <Layers size={19} className="mm-fcard-ico" />
                      <h3>Protocol Architecture</h3>
                    </div>
                    <p>Live Concordium Testnet contracts, CIS-8004, CIS-8, and Web3 ID ZK gate.</p>
                    <span className="mm-arrow-circle"><ArrowRight size={15} /></span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mm-fcard"
                    onClick={() => openSection("standards")}
                  >
                    <div className="mm-fcard-geo" aria-hidden="true" />
                    <div className="mm-fcard-head">
                      <ShieldCheck size={19} className="mm-fcard-ico" />
                      <h3>ERC-8004 Agent Card</h3>
                    </div>
                    <p>Inspect live /.well-known/agent.json and its deterministic SHA-256 hash.</p>
                    <span className="mm-arrow-circle"><ArrowRight size={15} /></span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mm-fcard"
                    onClick={() => openSection("x402")}
                  >
                    <div className="mm-fcard-geo" aria-hidden="true" />
                    <div className="mm-fcard-head">
                      <Coins size={19} className="mm-fcard-ico" />
                      <h3>x402 Sponsored PLT</h3>
                    </div>
                    <p>HTTP 402 Payment Required handshake with gasless EURQ and tUSDC settlement.</p>
                    <span className="mm-arrow-circle"><ArrowRight size={15} /></span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mm-fcard"
                    onClick={() => openSection("mcp")}
                  >
                    <div className="mm-fcard-geo" aria-hidden="true" />
                    <div className="mm-fcard-head">
                      <Terminal size={19} className="mm-fcard-ico" />
                      <h3>Live MCP Playground</h3>
                    </div>
                    <p>Execute JSON-RPC 2.0 tool calls directly against POST /mcp right in docs.</p>
                    <span className="mm-arrow-circle"><ArrowRight size={15} /></span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mm-fcard"
                    onClick={() => openSection("trace")}
                  >
                    <div className="mm-fcard-geo" aria-hidden="true" />
                    <div className="mm-fcard-head">
                      <FileCheck2 size={19} className="mm-fcard-ico" />
                      <h3>EU AI Act Art. 12 Trace</h3>
                    </div>
                    <p>Verify the SQLite WAL hash chain and download signed audit bundles.</p>
                    <span className="mm-arrow-circle"><ArrowRight size={15} /></span>
                  </motion.button>
                </div>
              </div>
            </section>
          </motion.div>
        ) : (
          /* EXACT MetaMask Docs Inner Page Layout (ref_docs_inner.png) */
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.26, ease: EASE }}
          >
            <div className="mm-subbar">
              <div className="mm-subbar-inner">
                <div className="mm-subbar-title">Signet Protocol Docs</div>
                <div className="mm-subtabs">
                  {DOC_SECTIONS.filter((s) => s.id !== "overview").map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`mm-subtab ${section === s.id ? "active" : ""}`}
                      onClick={() => openSection(s.id)}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mm-docs-shell">
              <aside className="mm-sidebar">
                <div className="mm-sidebar-group">
                  <div className="mm-sidebar-title">Getting Started</div>
                  <button type="button" className="mm-sidebar-link" onClick={() => openSection("overview")}>
                    Overview
                  </button>
                  <button
                    type="button"
                    className={`mm-sidebar-link ${section === "architecture" ? "active" : ""}`}
                    onClick={() => openSection("architecture")}
                  >
                    Architecture &amp; Contracts
                  </button>
                </div>
                <div className="mm-sidebar-group">
                  <div className="mm-sidebar-title">Concordium Standards</div>
                  <button
                    type="button"
                    className={`mm-sidebar-link ${section === "standards" ? "active" : ""}`}
                    onClick={() => openSection("standards")}
                  >
                    ERC-8004 &amp; CIS-8004 Card
                  </button>
                  <button
                    type="button"
                    className={`mm-sidebar-link ${section === "x402" ? "active" : ""}`}
                    onClick={() => openSection("x402")}
                  >
                    x402 Sponsored PLT
                  </button>
                </div>
                <div className="mm-sidebar-group">
                  <div className="mm-sidebar-title">Live Inspectors</div>
                  <button
                    type="button"
                    className={`mm-sidebar-link ${section === "mcp" ? "active" : ""}`}
                    onClick={() => openSection("mcp")}
                  >
                    Interactive MCP Playground
                  </button>
                  <button
                    type="button"
                    className={`mm-sidebar-link ${section === "trace" ? "active" : ""}`}
                    onClick={() => openSection("trace")}
                  >
                    EU AI Act Art. 12 Trace
                  </button>
                </div>
              </aside>

              <main className="mm-main">
                {section === "architecture" && (
                  <article className="mm-article">
                    <h1 id="arch-top">Architecture &amp; Live Contracts</h1>
                    <p className="mm-lead">
                      Signet anchors cross-chain ERC-8004 AI agents to Concordium Web3 ID human accountability, sponsored x402 PLT commerce, and EU AI Act Article 12 record-keeping.
                    </p>

                    <div className="mm-callout">
                      <div className="mm-callout-title">LIVE VS SANDBOX TRANSPARENCY</div>
                      <p style={{ marginBottom: 0 }}>
                        All block heights, CIS-8004 <code>&lt;12802,0&gt;</code> agent checksums, CIS-8 <code>&lt;12801,0&gt;</code> events, PLT compliance flags, and owner accounts are fetched live from Concordium Testnet. Zero-Wallet Judge Mode uses clearly labeled ephemeral Ed25519 signers for instant incognito x402 &amp; ZK verification.
                      </p>
                    </div>

                    <h2 id="arch-flow">End-to-End Request Flow</h2>
                    <pre className="mm-code-block"><code>{`Cross-Chain Agent (EVM / Solana / MCP)
  ├── 1. Discovery   GET /.well-known/agent.json     [ERC-8004 + CIS-8004 SHA-256]
  ├── 2. Trust Gate  POST /api/trust-gate/verify     [Web3 ID ZK: 6 predicates, 0B PII]
  ├── 3. Challenge   POST /api/x402/invoke           [HTTP 402 + PAYMENT-REQUIRED (EURQ)]
  ├── 4. Settle      POST /api/x402/invoke + X-PAYMENT [Ed25519 verify + Sponsor cosign -> 200]
  └── 5. Audit       GET  /api/ledger/export         [SQLite WAL SHA-256 chain + Ed25519]`}</code></pre>

                    <h2 id="arch-contracts">Live Concordium Testnet Contracts</h2>
                    <div className="mm-table-wrap">
                      <table className="mm-table">
                        <thead>
                          <tr><th>Component</th><th>Address / Endpoint</th><th>Live State</th><th>Explorer</th></tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td><strong>CIS-8004 Agent Registry</strong></td>
                            <td><code>&lt;12802,0&gt;</code></td>
                            <td>{telemetry?.contracts?.cis8004?.registeredAgents?.toLocaleString() ?? "1,812+"} registered agents</td>
                            <td>
                              <a href={telemetry?.contracts?.cis8004?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0"} target="_blank" rel="noopener noreferrer">
                                CCDScan ↗
                              </a>
                            </td>
                          </tr>
                          <tr>
                            <td><strong>CIS-8 External Key Registry</strong></td>
                            <td><code>&lt;12801,0&gt;</code></td>
                            <td>{telemetry?.contracts?.cis8?.totalBindings?.toLocaleString() ?? "1,359+"} binding events</td>
                            <td>
                              <a href={telemetry?.contracts?.cis8?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12801&dcontractAddressSubIndex=0"} target="_blank" rel="noopener noreferrer">
                                CCDScan ↗
                              </a>
                            </td>
                          </tr>
                          <tr>
                            <td><strong>Identity Providers &amp; ARs</strong></td>
                            <td><code>wallet-proxy /v0/ip_info</code></td>
                            <td>{telemetry?.identityLayer?.providerCount ?? 2} IDPs · 3 ARs</td>
                            <td><code>ccd:4221332d…</code></td>
                          </tr>
                          <tr>
                            <td><strong>Protocol-Level Tokens</strong></td>
                            <td><code>wallet-proxy /v0/plt/tokens</code></td>
                            <td>{telemetry?.plts?.totalCount ?? 33} live PLTs</td>
                            <td><code>EURQ · VCHF · tUSDC</code></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </article>
                )}

                {section === "standards" && (
                  <article className="mm-article">
                    <h1 id="std-top">ERC-8004 &amp; CIS-8004 Agent Card</h1>
                    <p className="mm-lead">
                      Served live at <a href="/.well-known/agent.json" target="_blank" rel="noopener noreferrer">/.well-known/agent.json ↗</a> and <code>/.well-known/agent-card.json</code> with deterministic <code>X-Agent-Card-SHA256</code> integrity header.
                    </p>

                    <div className="mm-callout">
                      <div className="mm-callout-title">LIVE CARD SHA-256 CHECKSUM</div>
                      <code style={{ wordBreak: "break-all" }}>{agentCard.sha256 || "Loading…"}</code>
                    </div>

                    <h2 id="std-json">Live Agent Card JSON</h2>
                    <pre className="mm-code-block" style={{ maxHeight: 460 }}>
                      <code>{agentCard.json || "Loading /.well-known/agent.json…"}</code>
                    </pre>
                  </article>
                )}

                {section === "x402" && (
                  <article className="mm-article">
                    <h1 id="x402-top">x402 Sponsored PLT Payments</h1>
                    <p className="mm-lead">
                      Implements the <code>@x402/concordium</code> Protocol 10 <code>exact</code> sponsored scheme so AI agents settle in EURQ or tUSDC with <code>0 CCD</code> gas.
                    </p>

                    <h2 id="x402-curl">Live 2-Step HTTP 402 Verification</h2>
                    <pre className="mm-code-block"><code>{`# Step 1: Receive real HTTP 402 Payment Required + PAYMENT-REQUIRED header
curl -i -X POST https://bot.fableim.lol/api/x402/invoke \\
  -H "Content-Type: application/json" \\
  -d '{"serviceId":"plt-compliance-quote","agentProfileId":"verified-evm-agent"}'

# Step 2: Retry with signed X-PAYMENT header -> HTTP 200 OK + PAYMENT-RESPONSE`}</code></pre>

                    <h2 id="x402-plts">Live Concordium Testnet Protocol-Level Tokens</h2>
                    <div className="mm-table-wrap">
                      <table className="mm-table">
                        <thead>
                          <tr><th>Token ID</th><th>Name</th><th>Decimals</th><th>AllowList</th><th>DenyList</th></tr>
                        </thead>
                        <tbody>
                          {(telemetry?.plts?.featured || []).map((plt) => (
                            <tr key={plt.tokenId}>
                              <td><code>{plt.tokenId}</code></td>
                              <td><strong>{plt.name}</strong></td>
                              <td><code>{plt.decimals}</code></td>
                              <td><span className={`mm-pill ${plt.allowList ? "mm-pill-violet" : "mm-pill-go"}`}>{String(plt.allowList)}</span></td>
                              <td><span className={`mm-pill ${plt.denyList ? "mm-pill-warn" : "mm-pill-go"}`}>{String(plt.denyList)}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                )}

                {section === "mcp" && (
                  <article className="mm-article">
                    <h1 id="mcp-top">Interactive MCP Playground</h1>
                    <p className="mm-lead">
                      Live JSON-RPC 2.0 Model Context Protocol server at <code>POST https://bot.fableim.lol/mcp</code> (protocol <code>2025-03-26</code>).
                    </p>

                    <div className="mcp-play-box">
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {["initialize", "tools/list", "tools/call", "resources/list"].map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`mcp-chip ${mcpMethod === m ? "active" : ""}`}
                            onClick={() => setMcpMethod(m)}
                          >
                            {m}
                          </button>
                        ))}
                      </div>

                      {mcpMethod === "tools/call" && (
                        <>
                          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mm-text-muted)" }}>
                            SELECT LIVE TOOL (6 AVAILABLE)
                          </div>
                          <div className="mcp-tool-chips">
                            {MCP_PRESETS.map((p) => (
                              <button
                                key={p.name}
                                type="button"
                                className={`mcp-chip ${mcpTool === p.name ? "active" : ""}`}
                                onClick={() => {
                                  setMcpTool(p.name);
                                  setMcpArgsText(JSON.stringify(p.args, null, 2));
                                }}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                          <textarea
                            className="mcp-textarea"
                            value={mcpArgsText}
                            onChange={(e) => setMcpArgsText(e.target.value)}
                            aria-label="MCP JSON arguments"
                          />
                        </>
                      )}

                      <div className="mcp-run-row">
                        <button
                          type="button"
                          className="mcp-btn"
                          disabled={mcpBusy}
                          onClick={() => runMcpCall()}
                        >
                          <Play size={14} /> {mcpBusy ? "Calling /mcp…" : `Send ${mcpMethod}`}
                        </button>
                        {mcpResponse && !mcpResponse.error && (
                          <span className="mm-pill mm-pill-violet">
                            HTTP {mcpResponse.status} · {mcpResponse.ms}ms
                          </span>
                        )}
                      </div>
                    </div>

                    {mcpResponse && (
                      <>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 24, marginBottom: 10, borderBottom: "1px solid var(--mm-border)", paddingBottom: 8 }}>
                          <h2 id="mcp-out" style={{ margin: 0, border: "none", padding: 0 }}>Live JSON-RPC 2.0 Response</h2>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className={`mcp-chip ${mcpViewMode === "structured" ? "active" : ""}`}
                              onClick={() => setMcpViewMode("structured")}
                            >
                              Structured
                            </button>
                            <button
                              type="button"
                              className={`mcp-chip ${mcpViewMode === "raw" ? "active" : ""}`}
                              onClick={() => setMcpViewMode("raw")}
                            >
                              Raw JSON-RPC
                            </button>
                          </div>
                        </div>
                        <pre className="mm-code-block" style={{ maxHeight: 420 }}>
                          <code>
                            {JSON.stringify(
                              mcpResponse.error
                                ? mcpResponse
                                : mcpViewMode === "structured" && mcpResponse.response?.result?.structuredContent
                                  ? mcpResponse.response.result.structuredContent
                                  : mcpResponse.response,
                              null,
                              2
                            )}
                          </code>
                        </pre>
                      </>
                    )}
                  </article>
                )}

                {section === "trace" && (
                  <article className="mm-article">
                    <h1 id="trace-top">EU AI Act Article 12 Audit Trace</h1>
                    <p className="mm-lead">
                      Every ZK gate check, x402 payment, CIS-8004 verification, and MCP tool invocation is chained in SQLite WAL with Ed25519 signatures and zero PII.
                    </p>

                    <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="mcp-btn"
                        onClick={() => apiGet("/api/ledger?limit=25").then((r) => r.ok && setLedger(r.data))}
                      >
                        Verify Hash Chain Now
                      </button>
                      <a className="mcp-btn mcp-btn-sec" href="/api/ledger/export" download style={{ textDecoration: "none" }}>
                        <Download size={14} /> Download Audit Bundle JSON
                      </a>
                    </div>

                    {ledger?.verification && (
                      <div className="mm-callout">
                        <div className="mm-callout-title">
                          INTEGRITY: {ledger.verification.valid ? "100% VALID SHA-256 + ED25519 CHAIN" : "BROKEN"}
                        </div>
                        <p style={{ marginBottom: 0 }}>
                          Entries: <strong>{ledger.verification.totalEntries}</strong> · Verifier Key: <code>{ledger.verification.verifierKeyId}</code> · Head: <code>{shortHash(ledger.verification.headHash, 12, 8)}</code>
                        </p>
                      </div>
                    )}

                    <h2 id="trace-entries">Recent Hash-Chained Audit Records</h2>
                    <div className="mm-table-wrap">
                      <table className="mm-table">
                        <thead>
                          <tr><th>#</th><th>Event</th><th>Verdict</th><th>Owner Commitment</th><th>Entry Hash</th></tr>
                        </thead>
                        <tbody>
                          {(ledger?.entries || []).slice(0, 15).map((e) => (
                            <tr key={e.entryId}>
                              <td><code>#{e.seq}</code></td>
                              <td><strong>{e.eventType}</strong></td>
                              <td>
                                <span className={`mm-pill ${e.verdict === "DENY" ? "mm-pill-warn" : "mm-pill-violet"}`}>
                                  {e.verdict}
                                </span>
                              </td>
                              <td><code>{shortHash(e.ownerCommitment, 12, 6)}</code></td>
                              <td><code>{shortHash(e.entryHash, 10, 6)}</code></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                )}
              </main>

              <aside className="mm-toc">
                <div className="mm-toc-title">On this page</div>
                <div className="mm-toc-list">
                  {section === "architecture" && (
                    <>
                      <a className="active" href="#arch-top">Overview</a>
                      <a href="#arch-flow">Request Flow</a>
                      <a href="#arch-contracts">Live Contracts</a>
                    </>
                  )}
                  {section === "standards" && (
                    <>
                      <a className="active" href="#std-top">Checksum</a>
                      <a href="#std-json">Live Card JSON</a>
                    </>
                  )}
                  {section === "x402" && (
                    <>
                      <a className="active" href="#x402-top">Sponsored Exact</a>
                      <a href="#x402-curl">2-Step HTTP 402</a>
                      <a href="#x402-plts">Live Testnet PLTs</a>
                    </>
                  )}
                  {section === "mcp" && (
                    <>
                      <a className="active" href="#mcp-top">Playground</a>
                      <a href="#mcp-out">JSON-RPC Output</a>
                    </>
                  )}
                  {section === "trace" && (
                    <>
                      <a className="active" href="#trace-top">Chain Integrity</a>
                      <a href="#trace-entries">Audit Records</a>
                    </>
                  )}
                </div>
              </aside>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
