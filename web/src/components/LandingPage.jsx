import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowUpRight, Plus, Minus, Zap, ShieldCheck, CheckCircle2, XCircle } from "lucide-react";
import { apiGet, apiPost, shortHash } from "../lib/api.js";

const EASE_EXPO = [0.16, 1, 0.3, 1];
const SPRING = { type: "spring", stiffness: 360, damping: 28 };

const ROW_1 = [
  ["C8", "CIS-8004"],
  ["E8", "ERC-8004"],
  ["K8", "CIS-8 KEYS"],
  ["ZK", "WEB3 ID"],
  ["402", "X402 PAY"],
  ["EQ", "EURQ PLT"],
];

const ROW_2 = [
  ["P10", "PROTOCOL 10"],
  ["SP", "SPONSORED TX"],
  ["EU", "AI ACT ART.12"],
  ["MC", "MCP 2.0"],
  ["ED", "ED25519"],
  ["CC", "CCDSCAN LIVE"],
];

const FAQS = [
  {
    q: "Do judges need a Concordium wallet or tokens to test?",
    a: "No. One-click Judge Mode runs live Concordium Testnet RPC reads, ZK verification, real HTTP 402 handshakes, and EU AI Act ledger chaining right in incognito.",
  },
  {
    q: "Which Concordium Testnet endpoints are queried live?",
    a: "Signet queries CCDScan Testnet GraphQL and Wallet Proxy live for block height, CIS-8004 <12802,0>, CIS-8 <12801,0>, Protocol-Level Tokens (EURQ, VCHF, tUSDC), and Identity Providers.",
  },
  {
    q: "Does the Verified by Concordium gate expose personal data?",
    a: "Never. Zero PII is disclosed or stored. Predicates prove verifiedHuman, age >= 18, non-sanctioned jurisdiction, and non-revocation via salted commitments.",
  },
  {
    q: "How do external AI agents discover and call Signet?",
    a: "Read /.well-known/agent.json for the ERC-8004/CIS-8004 card, negotiate x402 at POST /api/x402/invoke, or connect any MCP client to POST /mcp.",
  },
];

const revealProps = (delay = 0) => ({
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.14 },
  transition: { duration: 0.62, delay, ease: EASE_EXPO },
});

export default function LandingPage({ navigate }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [telemetry, setTelemetry] = useState(null);
  const [quickRun, setQuickRun] = useState(null);
  const [quickBusy, setQuickBusy] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    apiGet("/api/concordium/telemetry")
      .then((res) => {
        if (active && res.ok) setTelemetry(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function runQuickPreview() {
    setQuickBusy(true);
    try {
      const [allowRes, denyRes, chRes] = await Promise.all([
        apiPost("/api/trust-gate/verify", { profileId: "verified-evm-agent" }),
        apiPost("/api/trust-gate/verify", { profileId: "revoked-badge-agent" }),
        apiPost("/api/x402/invoke", {
          serviceId: "plt-compliance-quote",
          agentProfileId: "verified-evm-agent",
        }),
      ]);
      let settledRes = null;
      if (chRes.status === 402 && chRes.data?.challengeId) {
        const signed = await apiPost("/api/x402/sign-demo", {
          challengeId: chRes.data.challengeId,
        });
        if (signed.ok) {
          settledRes = await apiPost(
            "/api/x402/invoke",
            { serviceId: "plt-compliance-quote", agentProfileId: "verified-evm-agent" },
            { "X-PAYMENT": signed.data.headerValue }
          );
        }
      }
      setQuickRun({
        allow: allowRes.data,
        deny: denyRes.data,
        challengeStatus: chRes.status,
        settledStatus: settledRes?.status || null,
        receipt: settledRes?.data?.settlementReceipt || null,
      });
    } finally {
      setQuickBusy(false);
    }
  }

  const blockHeight = telemetry?.latestBlock?.height
    ? `#${telemetry.latestBlock.height.toLocaleString()}`
    : "#51,742,000+";
  const agentCount = telemetry?.contracts?.cis8004?.registeredAgents
    ? `${telemetry.contracts.cis8004.registeredAgents.toLocaleString()} Agents`
    : "1,812+ Agents";
  const pltCount = telemetry?.plts?.totalCount ? `${telemetry.plts.totalCount} Live PLTs` : "33 Live PLTs";

  return (
    <div className="perps-page">
      {/* Minimal Fixed MetaMask Perps Topbar */}
      <header className={`mm-topbar ${scrolled ? "scrolled" : ""}`}>
        <div className="mm-topbar-inner">
          <button type="button" className="mm-wordmark" onClick={() => navigate("/")}>
            Signet
            <span className="mm-wordmark-badge">CONCORDIUM</span>
          </button>

          <div className="mm-topbar-right">
            <button type="button" className="mm-nav-pill-link" onClick={() => navigate("/docs")}>
              Docs
            </button>
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              transition={SPRING}
              className="mm-btn mm-btn-black"
              onClick={() => navigate("/console")}
            >
              Launch Console
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={SPRING}
              className="mm-menu-circle"
              type="button"
              aria-label="Navigation menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className={`mm-burger ${menuOpen ? "open" : ""}`} />
            </motion.button>
          </div>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.32, ease: EASE_EXPO }}
              className="mm-menu-drawer"
            >
              <div className="mm-menu-drawer-inner">
                <button type="button" onClick={() => { setMenuOpen(false); navigate("/console?autorun=1"); }}>
                  1-Click Judge Mode
                </button>
                <button type="button" onClick={() => { setMenuOpen(false); navigate("/console"); }}>
                  Live Console
                </button>
                <button type="button" onClick={() => { setMenuOpen(false); navigate("/docs"); }}>
                  Developer Docs
                </button>
                <a href="/.well-known/agent.json" target="_blank" rel="noopener noreferrer">
                  ERC-8004 Card ↗
                </a>
                <a href="/mcp" target="_blank" rel="noopener noreferrer">
                  MCP Endpoint ↗
                </a>
                <a
                  href="https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  CIS-8004 CCDScan ↗
                </a>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main className="perps-main">
        {/* Section 1: Exact MetaMask Perps Light #f5f5f5 Hero Split */}
        <section className="hero-sec">
          <div className="mm-wrap hero-grid">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE_EXPO }}
            >
              <h1 className="hero-h1">
                Trust every
                <br />
                AI agent
              </h1>
              <p className="hero-p">
                Verify human accountability once with Concordium Web3 ID. Prove across EVM and Solana with zero PII.
              </p>
              <p className="hero-p">
                Settle x402 PLT payments gas-free and seal every call in an EU AI Act Article 12 ledger.
              </p>
              <div className="hero-cta-row">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING}
                  className="mm-btn mm-btn-black mm-btn-lg"
                  onClick={() => navigate("/console?autorun=1")}
                >
                  <Zap size={16} /> 1-Click Judge Mode
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING}
                  className="mm-btn mm-btn-outline mm-btn-lg"
                  onClick={() => navigate("/docs")}
                >
                  Developer Docs
                </motion.button>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.7, delay: 0.08, ease: EASE_EXPO }}
              className="hero-visual"
            >
              <div className="hero-glow-back" aria-hidden="true" />
              <motion.div
                whileHover={{ y: -5 }}
                transition={{ duration: 0.45, ease: EASE_EXPO }}
                className="hero-device-card"
              >
                <div className="hd-header">
                  <div className="hd-pair">
                    <span className="hd-icon">SG</span>
                    <div>
                      <div className="hd-title">
                        CIS-8004 <span className="hd-tag">&lt;12802,0&gt;</span>
                      </div>
                      <div className="hd-price">
                        {blockHeight} <span className="hd-delta">{agentCount}</span>
                      </div>
                    </div>
                  </div>
                  <span className="hd-live">
                    <span className="hd-live-dot" /> TESTNET LIVE
                  </span>
                </div>

                <div className="hd-chart" aria-hidden="true">
                  <div className="hd-bars">
                    {[38, 52, 44, 62, 68, 54, 74, 66, 82, 88, 76, 94].map((h, idx) => (
                      <motion.span
                        key={idx}
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ duration: 0.55, delay: 0.14 + idx * 0.03, ease: EASE_EXPO }}
                        style={{
                          height: `${h}%`,
                          background: [2, 5, 7, 10].includes(idx) ? "#ff6b2b" : "#a78bfa",
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="hd-dock">
                  <button
                    type="button"
                    className="hd-dock-pill hd-dock-violet"
                    onClick={() => navigate("/console")}
                  >
                    Verify ZK
                  </button>
                  <button
                    type="button"
                    className="hd-dock-pill hd-dock-orange"
                    onClick={() => navigate("/console?autorun=1")}
                  >
                    Pay x402
                  </button>
                </div>

                <div className="hd-foot-metrics">
                  <div>
                    <span>Sponsored Asset</span>
                    <strong>EURQ · 0 CCD Gas</strong>
                  </div>
                  <div>
                    <span>Protocol 10</span>
                    <strong>{pltCount}</strong>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </div>

          <p className="hero-disclaimer">
            Live Concordium Testnet telemetry via CCDScan GraphQL &amp; Wallet Proxy. Zero-wallet judge mode uses labeled ephemeral Ed25519 signers.
          </p>
        </section>

        {/* Section 2: Dual-Row 60fps Marquee */}
        <section id="standards" className="marquee-sec">
          <div className="mm-wrap">
            <motion.h2 {...revealProps()} className="sec-h2 center">
              Protocol-native agent standards
            </motion.h2>
          </div>
          <div className="marquee-stack">
            <div className="marquee-row marquee-left">
              <div className="marquee-track">
                {[...ROW_1, ...ROW_1].map(([ico, name], i) => (
                  <div key={i} className="ticker-card">
                    <span className="tk-ico">{ico}</span>
                    <b>{name}</b>
                  </div>
                ))}
              </div>
            </div>
            <div className="marquee-row marquee-right">
              <div className="marquee-track">
                {[...ROW_2, ...ROW_2].map(([ico, name], i) => (
                  <div key={i} className="ticker-card">
                    <span className="tk-ico">{ico}</span>
                    <b>{name}</b>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: 4 Pastel Capability Cards */}
        <section id="capabilities" className="cards-sec">
          <div className="mm-wrap">
            <motion.h2 {...revealProps()} className="sec-h2 center">
              Zero PII. Full accountability.
            </motion.h2>

            <div className="showcase-grid">
              <motion.article
                {...revealProps(0)}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.35, ease: EASE_EXPO }}
                className="scard scard-peach"
              >
                <div className="scard-stage">
                  <div className="mini-ui">
                    <div className="mini-ui-top">
                      <span>Web3 ID Gate</span>
                      <span className="mini-tag-orange">ZKP</span>
                    </div>
                    <div className="mini-ui-val">
                      6 / 6 <small>Predicates</small>
                    </div>
                    <div className="mini-ui-row">
                      <span>PII Disclosed</span>
                      <b>0 bytes</b>
                    </div>
                    <div className="mini-ui-btn">Verified by Concordium</div>
                  </div>
                </div>
                <h3>ZK Accountability</h3>
                <p>Verify human ownership once. Prove everywhere, reveal nothing.</p>
              </motion.article>

              <motion.article
                {...revealProps(0.06)}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.35, ease: EASE_EXPO }}
                className="scard scard-lavender"
              >
                <div className="scard-stage">
                  <div className="mini-ui">
                    <div className="mini-ui-top">
                      <span>CIS-8004 / CIS-8</span>
                      <span className="mini-tag-violet">LIVE</span>
                    </div>
                    <div className="mini-ui-val">
                      &lt;12802,0&gt;
                    </div>
                    <div className="mini-ui-row">
                      <span>Registered</span>
                      <b>{telemetry?.contracts?.cis8004?.registeredAgents ?? 1812}</b>
                    </div>
                    <div className="mini-ui-btn mini-btn-violet">SHA-256 Verified</div>
                  </div>
                </div>
                <h3>Cross-Chain Registry</h3>
                <p>Link EVM and Solana agent cards directly to Concordium identity.</p>
              </motion.article>

              <motion.article
                {...revealProps(0.12)}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.35, ease: EASE_EXPO }}
                className="scard scard-blue"
              >
                <div className="scard-stage">
                  <div className="mini-ui mini-ui-center">
                    <div className="mini-pill-violet">HTTP 402 · EURQ</div>
                    <div className="mini-pill-orange">Sponsored · 0 CCD</div>
                  </div>
                </div>
                <h3>Gasless x402 PLT</h3>
                <p>Negotiate HTTP 402 micro-payments with facilitator-sponsored fees.</p>
              </motion.article>

              <motion.article
                {...revealProps(0.18)}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.35, ease: EASE_EXPO }}
                className="scard scard-slate"
              >
                <div className="scard-stage">
                  <div className="mini-ui">
                    <div className="mini-ui-top">
                      <span>Article 12</span>
                      <span className="mini-tag-slate">SQLite WAL</span>
                    </div>
                    <div className="mini-ui-val">SHA-256</div>
                    <div className="mini-ui-row">
                      <span>Attestation</span>
                      <b>Ed25519</b>
                    </div>
                    <div className="mini-ui-btn mini-btn-slate">Export Audit JSON</div>
                  </div>
                </div>
                <h3>EU AI Act Ledger</h3>
                <p>Hash-chain every decision and export regulatory bundles in one click.</p>
              </motion.article>
            </div>
          </div>
        </section>

        {/* Section 4: 3 Alternating Zig-Zag Steps */}
        <section id="how-it-works" className="zigzag-sec">
          <div className="mm-wrap">
            <motion.h2 {...revealProps()} className="sec-h2 center">
              How accountable commerce works
            </motion.h2>

            <motion.div {...revealProps()} className="zz-row">
              <div className="zz-visual zz-stage-peach">
                <div className="zz-pill-stack">
                  <div className="zz-dark-pill">
                    <span className="zz-dot zz-dot-violet">EV</span>
                    <div>
                      <b>Base EVM Executor</b>
                      <small>CIS-8 Bound · EU Owner</small>
                    </div>
                    <span className="zz-amt">ALLOW</span>
                  </div>
                  <div className="zz-dark-pill zz-offset">
                    <span className="zz-dot zz-dot-blue">SO</span>
                    <div>
                      <b>Solana Router</b>
                      <small>CIS-8 Bound · CH Owner</small>
                    </div>
                    <span className="zz-amt">ALLOW</span>
                  </div>
                  <div className="zz-dark-pill">
                    <span className="zz-dot zz-dot-orange">RV</span>
                    <div>
                      <b>Revoked Bot</b>
                      <small>AR#1 Credential Revoked</small>
                    </div>
                    <span className="zz-amt zz-amt-deny">DENY</span>
                  </div>
                </div>
              </div>
              <div className="zz-copy">
                <h3>Gate with Web3 ID</h3>
                <p>Allow verified agents across any chain and reject revoked bots before settlement.</p>
              </div>
            </motion.div>

            <motion.div {...revealProps()} className="zz-row zz-reverse">
              <div className="zz-copy">
                <h3>Settle x402 gas-free</h3>
                <p>Receive HTTP 402 terms, sign a sponsored EURQ transfer, and settle via facilitator.</p>
              </div>
              <div className="zz-visual zz-stage-lavender">
                <div className="zz-dark-box">
                  <div className="zz-box-big">0.25 EURQ</div>
                  <div className="zz-box-sub">@x402/concordium · exact scheme</div>
                  <div className="zz-slider-track">
                    <div className="zz-slider-fill" />
                    <span className="zz-slider-knob" />
                  </div>
                  <div className="zz-box-kv">
                    <span>Agent Gas</span>
                    <b>0.000 CCD</b>
                  </div>
                  <div className="zz-box-kv">
                    <span>Finality</span>
                    <b>ConcordiumBFT</b>
                  </div>
                </div>
              </div>
            </motion.div>

            <motion.div {...revealProps()} className="zz-row">
              <div className="zz-visual zz-stage-blue">
                <div className="zz-dark-box">
                  <div className="zz-box-kv">
                    <span>Anchor</span>
                    <b>{blockHeight}</b>
                  </div>
                  <div className="zz-box-kv">
                    <span>Chain</span>
                    <b>SHA-256 + Ed25519</b>
                  </div>
                  <div className="zz-box-kv">
                    <span>PII Stored</span>
                    <b>0 bytes</b>
                  </div>
                  <div className="zz-confirm-pill">Article 12 Sealed</div>
                </div>
              </div>
              <div className="zz-copy">
                <h3>Seal auditable proof</h3>
                <p>Chain every call to a live Concordium block for instant EU AI Act compliance.</p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Section 5: Embedded Obsidian Instant Preview */}
        <section className="pro-sec">
          <div className="mm-wrap">
            <div className="pro-head">
              <div>
                <h2 className="sec-h2 pro-h2">Test live in one click</h2>
                <p className="pro-lead">
                  Run a real ZK allow/deny check + genuine HTTP 402 → 200 handshake right now, or open the full Console.
                </p>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="mm-btn mm-btn-violet"
                  disabled={quickBusy}
                  onClick={runQuickPreview}
                >
                  <Zap size={15} /> {quickBusy ? "Running Live Probe…" : "Run Quick Live Test"}
                </button>
                <button
                  type="button"
                  className="mm-btn mm-btn-white"
                  onClick={() => navigate("/console?autorun=1")}
                >
                  Open Full Console <ArrowUpRight size={15} />
                </button>
              </div>
            </div>

            <div className="obs-grid-2">
              <div className="obs-card">
                <div className="obs-card-head">
                  <div>
                    <div className="obs-card-title">
                      <ShieldCheck size={17} color="#c084fc" /> Live Concordium Testnet
                    </div>
                    <div className="obs-card-sub">Real-time CCDScan GraphQL &amp; Wallet Proxy reads</div>
                  </div>
                  <span className="obs-pill obs-pill-violet">
                    {telemetry?.live ? "● LIVE RPC" : "SYNCING"}
                  </span>
                </div>
                <div className="obs-kv-box">
                  <div className="obs-kv">
                    <span>Latest Finalized Block</span>
                    {telemetry?.latestBlock?.ccdscanUrl ? (
                      <a href={telemetry.latestBlock.ccdscanUrl} target="_blank" rel="noopener noreferrer">
                        {blockHeight} ↗
                      </a>
                    ) : (
                      <code>{blockHeight}</code>
                    )}
                  </div>
                  <div className="obs-kv">
                    <span>CIS-8004 Registry</span>
                    <a
                      href={telemetry?.contracts?.cis8004?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0"}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      &lt;12802,0&gt; ({agentCount}) ↗
                    </a>
                  </div>
                  <div className="obs-kv">
                    <span>CIS-8 Key Registry</span>
                    <a
                      href={telemetry?.contracts?.cis8?.ccdscanUrl || "https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12801&dcontractAddressSubIndex=0"}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      &lt;12801,0&gt; ({telemetry?.contracts?.cis8?.totalBindings?.toLocaleString() ?? "1,359"} bindings) ↗
                    </a>
                  </div>
                  <div className="obs-kv">
                    <span>Protocol-Level Tokens</span>
                    <code>{pltCount} (EURQ · VCHF · tUSDC)</code>
                  </div>
                </div>
              </div>

              <div className="obs-card">
                <div className="obs-card-head">
                  <div>
                    <div className="obs-card-title">
                      <Zap size={17} color="#ff6b2b" /> Live Handshake Output
                    </div>
                    <div className="obs-card-sub">ZK Gate contrast + HTTP 402 → X-PAYMENT → 200</div>
                  </div>
                  <span className="obs-pill obs-pill-orange">
                    {quickRun ? `HTTP ${quickRun.challengeStatus} → ${quickRun.settledStatus}` : "READY"}
                  </span>
                </div>

                {quickRun ? (
                  <div className="obs-kv-box">
                    <div className="obs-kv">
                      <span>Verified EVM Agent</span>
                      <strong style={{ color: "#d8b4fe", display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <CheckCircle2 size={14} /> {quickRun.allow?.verdict} ({quickRun.allow?.reasonCode})
                      </strong>
                    </div>
                    <div className="obs-kv">
                      <span>Revoked Bot Contrast</span>
                      <strong style={{ color: "#ffb08a", display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <XCircle size={14} /> {quickRun.deny?.verdict} ({quickRun.deny?.reasonCode})
                      </strong>
                    </div>
                    <div className="obs-kv">
                      <span>x402 Settlement</span>
                      <code>
                        {quickRun.receipt?.amountDisplay} · Gas {quickRun.receipt?.gasPaidByAgentCcd} CCD
                      </code>
                    </div>
                    <div className="obs-kv">
                      <span>Receipt Digest</span>
                      <code>{shortHash(quickRun.receipt?.txHash, 10, 8)}</code>
                    </div>
                  </div>
                ) : (
                  <div className="obs-kv-box">
                    <div className="obs-kv">
                      <span>Step 1 · ZK Gate</span>
                      <code>Base EVM (ALLOW) vs Revoked Bot (DENY)</code>
                    </div>
                    <div className="obs-kv">
                      <span>Step 2 · x402 Quote</span>
                      <code>POST /api/x402/invoke → HTTP 402</code>
                    </div>
                    <div className="obs-kv">
                      <span>Step 3 · Sponsored Settle</span>
                      <code>X-PAYMENT Ed25519 retry → HTTP 200</code>
                    </div>
                    <div className="obs-kv">
                      <span>Step 4 · Audit Chain</span>
                      <code>SQLite WAL EU AI Act Art. 12 sealed</code>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 6: Minimal Split CTA */}
        <section className="cta-sec">
          <div className="mm-wrap">
            <motion.div {...revealProps()} className="cta-banner">
              <h2 className="cta-h2">Inspect standards &amp; live MCP</h2>
              <div className="cta-btns">
                <button
                  type="button"
                  className="mm-btn mm-btn-white mm-btn-lg"
                  onClick={() => navigate("/docs")}
                >
                  Developer Docs <ArrowUpRight size={16} />
                </button>
                <button
                  type="button"
                  className="mm-btn mm-btn-violet mm-btn-lg"
                  onClick={() => navigate("/console")}
                >
                  Obsidian Console <ArrowUpRight size={16} />
                </button>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Section 7: Silky Framer Motion FAQ */}
        <section id="faq" className="faq-sec">
          <div className="mm-wrap faq-grid">
            <div>
              <h2 className="sec-h2">Common questions</h2>
            </div>
            <div className="faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className="faq-acc">
                    <button
                      type="button"
                      className="faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    >
                      <span>{item.q}</span>
                      {isOpen ? <Minus size={18} /> : <Plus size={18} />}
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.34, ease: EASE_EXPO }}
                          style={{ overflow: "hidden" }}
                        >
                          <div className="faq-body">{item.a}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="mm-footer">
        <div className="mm-wrap mm-footer-inner">
          <div>
            <strong>Signet</strong> · Concordium Trusted Agents Gateway · <code>bot.fableim.lol</code>
          </div>
          <div className="mm-footer-links">
            <button type="button" onClick={() => navigate("/console")}>Console</button>
            <button type="button" onClick={() => navigate("/docs")}>Docs</button>
            <a href="/.well-known/agent.json" target="_blank" rel="noopener noreferrer">agent.json</a>
            <a href="/mcp" target="_blank" rel="noopener noreferrer">MCP</a>
            <a
              href="https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0"
              target="_blank"
              rel="noopener noreferrer"
            >
              CCDScan &lt;12802,0&gt;
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
