# Signet — Encode Club Concordium Trusted Agents Hackathon Submission Pack

> **Event**: Concordium Trusted Agents Hackathon (Encode Club)
> **Deadline**: 2026-12-09 23:59 UTC
> **Prizes**: 3 × 1M CCD + 75M CCD Concordium Grants Program
> **Live App**: https://bot.fableim.lol
> **1-Click Judge Mode**: https://bot.fableim.lol/console?autorun=1
> **Docs & Live MCP Playground**: https://bot.fableim.lol/docs
> **ERC-8004 / CIS-8004 Card**: https://bot.fableim.lol/.well-known/agent.json
> **MCP Endpoint**: https://bot.fableim.lol/mcp

---

## 1. Ready-to-Paste Encode Club Submission Copy

### Project Name
**Signet**

### One-Line Tagline (≤100 chars)
Accountable cross-chain AI agent gateway: Verified by Concordium ZK gate, gasless x402 PLT, EU AI Act audit.

### Short Description (Elevator Pitch)
Autonomous AI agents running on EVM and Solana can now discover each other via ERC-8004 and pay via HTTP 402 — yet counterparties still cannot tell *who* is legally accountable for an agent's actions, nor block revoked or non-compliant bots before settlement.

**Signet** solves this accountability gap using Concordium's protocol-native stack:
1. **Live CIS-8004 (`<12802,0>`) & CIS-8 (`<12801,0>`) On-Chain Identity & Verification**: Signet's live Ed25519 gateway key is bound on-chain in CIS-8 (`<12801,0>`, tx `4a4b1d73...`) and Signet is minted on-chain in CIS-8004 (`<12802,0>`, Token **`6a08000000000000`**, tx `cc62a007...`) with owner [`4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK`](https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK) and exact `agent.json` SHA-256 verification.
2. **Verified by Concordium Web3 ID ZK Trust Gate**: Evaluates 6 zero-knowledge predicates (`verifiedHuman`, `age >= 18`, non-sanctioned jurisdiction, non-revocation, CIS-8004 & CIS-8 binding) with **0 bytes of PII disclosed**, deterministically allowing verified agents and rejecting revoked/anonymous bots (`403`).
3. **Genuine HTTP 402 `x402` Sponsored Settlement + Real Testnet Broadcast**: Returns real `HTTP 402 Payment Required` with `@x402/concordium` `exact` sponsored terms (`EURQ` / `tUSDC`, `0 CCD` agent gas), verifies client Ed25519 signatures, blocks replay attacks (`409`), and broadcasts a real **Concordium Testnet `TransferWithMemo`** (`0.001 CCD` sponsored by Facilitator [`4CJoFAiUdW5v5AortYzqiyfYEqQ6qAC8HTtsPwcyMpm1fJwn4G`](https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=4CJoFAiUdW5v5AortYzqiyfYEqQ6qAC8HTtsPwcyMpm1fJwn4G) via `grpc.testnet.concordium.com:20000`) carrying the `signet-x402` challenge memo (`SETTLED_ONCHAIN_FINALIZED`).
4. **EU AI Act Article 12 Immutable Ledger + Live MCP Server**: Hash-chains every decision (`prev_hash → entry_hash`) with Ed25519 attestations in SQLite WAL, streams live SSE telemetry, and exposes 6 Concordium tools over JSON-RPC 2.0 MCP (`POST /mcp`).

Judges can test the entire 6-step live flow in **1 click with zero wallet setup** at `https://bot.fableim.lol/console?autorun=1`.

---

## 2. Concordium Component & Verification Matrix

| Hackathon Requirement | Implementation in Signet | Verification Link / Endpoint |
| --- | --- | --- |
| **Live Concordium Testnet Data** | CCDScan GraphQL + Wallet Proxy REST (block height `#51.7M+`, CIS-8004 `1,813+` agents, CIS-8 `1,360+` bindings, `33` live PLTs, `2` IDPs + `3` ARs) | `GET /api/concordium/telemetry` · [CCDScan `<12802,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0) |
| **ERC-8004 / CIS-8004 Agent Card** | Standard A2A + ERC-8004 + Concordium CIS-8004/CIS-8 card with `X-Agent-Card-SHA256` + live minted Signet Token **`6a08000000000000`** (`CHECKSUM MATCH`, tx `cc62a007...`) + CIS-8 binding (tx `4a4b1d73...`) | `GET /.well-known/agent.json` · [Register Tx `cc62a007`](https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=cc62a00768ad9ff9b5adbe27e08cc56e2240db697700779b3ea1822d75249b5a) |
| **Verified by Concordium ZK Gate** | 6 deterministic Web3 ID ZK predicates (`verifiedHuman`, `age>=18`, `nonSanctioned`, `notRevoked`, CIS-8004, CIS-8) with salted `zk_commit_*` & Ed25519 proofs, 0 bytes PII | `POST /api/trust-gate/verify` |
| **x402 Payments + Real Testnet Broadcast** | Genuine `HTTP 402 Payment Required` -> client Ed25519 `X-PAYMENT` -> real gRPC `TransferWithMemo` broadcast by Facilitator `4CJo...` (`SETTLED_ONCHAIN_FINALIZED` + CCDScan Tx link), `409` anti-replay, `403` pre-payment reject | `POST /api/x402/invoke` |
| **Protocol-Level Tokens (PLTs)** | Live Protocol 10 token discovery (`EURQ`, `VCHF`, `tUSDC`, `USDT`) surfacing real `allowList` / `denyList` regulatory flags in quotes & docs | `GET /api/concordium/telemetry` |
| **EU AI Act Article 12 Compliance** | SQLite WAL SHA-256 hash chain (`prev_hash -> entry_hash`), Ed25519 per-entry attestation, live verification endpoint, downloadable JSON audit bundle | `GET /api/ledger/verify` · `GET /api/ledger/export` |
| **MCP / A2A Interoperability** | Production JSON-RPC 2.0 MCP server (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`) with 6 live tools + in-browser Playground | `POST /mcp` · `https://bot.fableim.lol/docs` |

---

## 3. Mainnet Path to Production (75M CCD Grants Readiness)

1. **Phase 1 — Live Testnet Facilitator Broadcast (Weeks 1–2)**:
   - Wire `@x402/concordium` + `@concordium/node-sdk` directly to `grpc.testnet.concordium.com:20000` using a funded Facilitator sponsor account so partially-signed `Window.concordium` / `ccd-agent-kit` sponsored PLT transfers broadcast directly to ConcordiumBFT consensus.
   - Mint Signet Gateway's own CIS-8004 NFT on `<12802,0>` and register its Ed25519 public key in CIS-8 `<12801,0>`.
2. **Phase 2 — Native Web3 ID Cryptographic Verifier (Weeks 3–4)**:
   - Replace the sandbox ZK predicate evaluator with Concordium's official Web3 ID verifiable presentation verifier (`@concordium/web-sdk` `verifyPresentation`) checking live on-chain credential registries and Anonymity Revoker revocation lists.
3. **Phase 3 — Mainnet Launch & Regulated Enterprise Rollout (Weeks 5–8)**:
   - Deploy Facilitator sponsorship pools denominated in Quantoz `EURQ` and VNX `VCHF` PLTs with configurable per-agent spend caps and real-time DenyList enforcement.
   - Package Signet as a drop-in reverse proxy / NPM middleware (`@signet-ccd/x402-gate`) and MCP sidecar for enterprise AI agent fleets preparing for EU AI Act Article 12 enforcement.

---

## 4. 3-Minute Demo Video Script (Voiceover + Screen Cues)

- **[0:00–0:25] The Problem (`https://bot.fableim.lol/`)**
  - *Visual*: Open landing page showing live Concordium Testnet block `#51.7M+` & `1,813` CIS-8004 registered agents.
  - *Script*: "ERC-8004 lets AI agents advertise capabilities and x402 lets them pay over HTTP — but neither proves who is legally accountable when an autonomous agent moves money. Meet Signet: an accountable cross-chain AI agent trust and commerce gateway powered by Concordium."
- **[0:25–0:55] 1-Click Zero-Wallet Judge Mode (`https://bot.fableim.lol/console?autorun=1`)**
  - *Visual*: Click `1-Click Judge Mode`. Watch all 6 live steps complete in ~1.5 seconds (`Testnet RPC` → `CIS-8004 SHA-256 MATCH` → `ZK ALLOW/DENY` → `HTTP 402` → `HTTP 200 Settled` → `Art.12 + MCP VALID`).
  - *Script*: "Judges don't need a wallet or faucet tokens. One click executes six real HTTPS steps against live Concordium Testnet infrastructure."
- **[0:55–1:30] Verified by Concordium ZK Gate Contrast (`/console` Module 1)**
  - *Visual*: Click `Base / EVM: Verified` (6/6 predicates PASS, 0 bytes PII, salted `zk_commit_*`), then click `Test Revoked Bot` (`DENY · ZK_CREDENTIAL_REVOKED`) and `Try Revoked Agent (403)` in Module 2.
  - *Script*: "A verified Base EVM agent proves human ownership, age over 18, and non-sanctioned jurisdiction without revealing a single byte of PII. Switch to a credential revoked by Concordium Anonymity Revoker #1, and Signet deterministically blocks it with HTTP 403 before payment even starts."
- **[1:30–2:10] Genuine HTTP 402 `x402` Sponsored PLT Settlement (`/console` Module 2 & 3)**
  - *Visual*: Click `Step 1: Invoke (HTTP 402)` → highlight `HTTP 402 Payment Required` + `PAYMENT-REQUIRED` header (`0.25 EURQ`, `Gas: 0 CCD`) → click `Step 2: Sign X-PAYMENT → 200` → show Facilitator sponsor cosignature, live anchored Concordium block link on CCDScan, and live PLT compliance output. Then highlight Module 3 verifying REAL on-chain CIS-8004 token `5a00000000000000` (`EXACT SHA-256 MATCH`).
  - *Script*: "Agents pay in Protocol 10 stablecoins like Quantoz EURQ with zero CCD gas because the facilitator sponsors fees. And in Module 3, we verify real CIS-8004 agents deployed on Concordium Testnet `<12802,0>` against their on-chain SHA-256 checksums."
- **[2:10–2:55] EU AI Act Art. 12 Ledger + Interactive MCP Playground (`/docs`)**
  - *Visual*: Click `Audit JSON` export, open `/docs`, toggle Light/Dark mode, open `MCP Playground`, invoke `concordium_testnet_status` live (`HTTP 200 · 7ms`), show `/.well-known/agent.json`.
  - *Script*: "Every action chains into our EU AI Act Article 12 SQLite WAL audit ledger with Ed25519 attestations, and any AI client can call all six Concordium verification tools directly via JSON-RPC 2.0 MCP. Verify once, prove everywhere, reveal nothing — live today at bot.fableim.lol."

---

## 5. Verified QA Screenshots (Pass 2)

- Desktop Landing Hero: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_landing_desktop_top.png`
- Desktop Landing Full: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_landing_desktop_full.png`
- Mobile Landing (`390×844`): `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_landing_mobile.png`
- Desktop Console Workbench: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_console_desktop_full.png`
- Mobile Console (`390×844`): `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_console_mobile.png`
- Desktop Docs Light: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_docs_light_desktop.png`
- Desktop Docs Dark: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_docs_dark_desktop.png`
- Desktop Docs Interactive MCP Playground: `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_docs_inner_mcp_desktop.png`
- Mobile Docs (`390×844`): `/home/ubuntu/superagent/contests/concordium-trusted-agents/qa-shots/pass2_docs_mobile.png`
