# Signet — Accountable Cross-Chain AI Agent Commerce & Trust Gateway

> **Concordium Trusted Agents Hackathon (Encode Club)**
> Live Deployment: **https://bot.fableim.lol** · Console: **https://bot.fableim.lol/console** · Docs & MCP Playground: **https://bot.fableim.lol/docs**
> Agent Card: **https://bot.fableim.lol/.well-known/agent.json** · MCP Endpoint: **https://bot.fableim.lol/mcp**

**Signet** bridges autonomous cross-chain AI agents (EVM, Solana, A2A, MCP) to **Concordium's protocol-level Web3 ID accountability**, **CIS-8004 (`<12802,0>`) / CIS-8 (`<12801,0>`) registries**, **x402 Sponsored Protocol-Level Token (PLT) payments**, and **EU AI Act Article 12** hash-chained audit record-keeping.

---

## Live Architecture

```text
Cross-Chain AI Agent (Base EVM / Solana / MCP / Browser Judge)
  │
  ├── 1. Discovery        GET  /.well-known/agent.json         ERC-8004 + CIS-8004 Agent Card + X-Agent-Card-SHA256
  ├── 2. On-Chain Check   POST /api/concordium/inspect-agent   Live <12802,0> metadataChecksum == SHA-256(card) + CCDScan owner lookup
  ├── 3. ZK Trust Gate    POST /api/trust-gate/verify          6 Web3 ID ZK predicates (0 bytes PII), Ed25519 attested ALLOW/DENY
  ├── 4. HTTP 402 Quote   POST /api/x402/invoke                Genuine HTTP 402 + PAYMENT-REQUIRED (@x402/concordium exact, 0 CCD gas)
  ├── 5. Sponsored Settle POST /api/x402/invoke (+ X-PAYMENT)  Ed25519 sender verify + Facilitator sponsor cosign -> HTTP 200 + deliverable
  ├── 6. EU AI Act Art.12 GET  /api/ledger/export              SQLite WAL SHA-256 hash chain (prev_hash -> entry_hash) + Ed25519
  ├── 7. Live Telemetry   GET  /api/stream (SSE)               Real-time event stream for console & auditors
  └── 8. MCP Server       POST /mcp                            JSON-RPC 2.0 (protocol 2025-03-26) with 6 live Concordium tools
```

---

## Real Live Concordium Testnet Integrations

Every chain metric and contract read is fetched **live** from Concordium Testnet (`ccd:4221332d34e1694168c2a0c0b3fd0f27`):

| Layer | Live Endpoint / Contract | What Signet Verifies Live | Explorer |
| --- | --- | --- | --- |
| **Blocks & Consensus** | `api-ccdscan-fungy.testnet.concordium.com/api/graphql` + `wallet-proxy.testnet.concordium.com/v0/health` | Live block height (`#51.7M+`), block hash, slot time, finality | [CCDScan Testnet](https://testnet.ccdscan.io/) |
| **CIS-8004 Agent Registry** | `<12802,0>` via CCDScan GraphQL + Wallet Proxy `/v0/CIS2TokenMetadata/12802/0` | Live registered agent count (`1,813+`), on-chain `metadataURL`, live remote `agent-card.json` SHA-256 match, owner account lookup | [CCDScan `<12802,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12802&dcontractAddressSubIndex=0) · [CCDExplorer](https://ccdexplorer.io/testnet/instance/12802/0) |
| **CIS-8 External Key Registry** | `<12801,0>` via CCDScan GraphQL | Live cross-chain key binding event count (`1,360+`) and latest tx hash | [CCDScan `<12801,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=12801&dcontractAddressSubIndex=0) · [CCDExplorer](https://ccdexplorer.io/testnet/instance/12801/0) |
| **Protocol-Level Tokens (PLTs)** | `wallet-proxy.testnet.concordium.com/v0/plt/tokens` | Live catalog (`33` PLTs including `EURQ`, `VCHF`, `tUSDC`, `USDT`) with real Protocol 10 `allowList` / `denyList` compliance flags | Testnet Protocol 10 |
| **Identity Providers & ARs** | `wallet-proxy.testnet.concordium.com/v0/ip_info` | Live Testnet Identity Providers (`IP#0`, `IP#3`) & Anonymity Revokers (`AR 1–3`) | Concordium Web3 ID |

### Explicit Live On-Chain Writes & Zero-Wallet Client Mode Transparency
- **Live On-Chain Registration & Settlement (Concordium Testnet)**:
  - **Signet Owner Account (`IP#0`)**: [`4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK`](https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK) (creation tx `7d4d4ebb59ed07868e02486c58ca344c1c9d0662ea9b0baa06fd1fbcaa4e1326`)
  - **x402 Facilitator Sponsor (`IP#0`)**: [`4CJoFAiUdW5v5AortYzqiyfYEqQ6qAC8HTtsPwcyMpm1fJwn4G`](https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=4CJoFAiUdW5v5AortYzqiyfYEqQ6qAC8HTtsPwcyMpm1fJwn4G) (creation tx `4e7fc2cf2be699cfd187147018c33ea92183d42d66de4f3fb7f39fc8e094d3f6`)
  - **CIS-8 `<12801,0>` Gateway Key Binding**: Ed25519 key `3e2bc73b9fdd47b0413f4661fcca7e9b54907ddee889d05771dce9e647b6f848` bound on-chain under namespace `signet-gateway` ([tx `4a4b1d73...`](https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=4a4b1d737a8746ada79dc31b4acab89c894837e8e5f99608e7740cadd9a0ed33)).
  - **CIS-8004 `<12802,0>` Agent Registration**: Token **`6a08000000000000`** minted on-chain linking `https://bot.fableim.lol/.well-known/agent.json` + exact SHA-256 `e2affa59386ae8e8fb2216854475689850add099a142f48f3652a88b731ff49a` + CIS-8 reference ([tx `cc62a007...`](https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=cc62a00768ad9ff9b5adbe27e08cc56e2240db697700779b3ea1822d75249b5a)).
  - **x402 Real Testnet Broadcast (`TransferWithMemo`)**: Step-2 `/api/x402/invoke` settlement broadcasts a real sponsored `TransferWithMemo` (`0.001 CCD`) from the Sponsor account to the Signet Provider account over `grpc.testnet.concordium.com:20000` with the x402 challenge/service memo, returning the finalized on-chain `txHash` and CCDScan URL (`SETTLED_ONCHAIN_FINALIZED`).
- **Live Testnet Reads**: Block height, block hash, CIS-8004 `<12802,0>` token metadata & SHA-256 verification, CIS-8 `<12801,0>` event counts, account balances/tx counts, Protocol-10 PLTs, and IP/AR registry are 100% live Concordium Testnet RPC reads.
- **Zero-Wallet Client Mode (`sandbox_ephemeral_ed25519` client auth)**: To let judges test the entire flow in 1 click inside an incognito browser with zero wallet setup or faucet wait, `/api/x402/sign-demo` creates an ephemeral Ed25519 client authorization signature for `X-PAYMENT`; once verified, the Facilitator settles with a real sponsored transaction on Concordium Testnet (`signatureMode: "concordium_testnet_transfer_with_memo"`).

---

## Quick Verification Commands

```bash
# 1. Inspect ERC-8004 / CIS-8004 Agent Card + SHA-256 header
curl -i https://bot.fableim.lol/.well-known/agent.json

# 2. Query live Concordium Testnet telemetry
curl -s https://bot.fableim.lol/api/concordium/telemetry | jq '{live, block: .latestBlock.height, cis8004: .contracts.cis8004.registeredAgents, plts: .plts.totalCount}'

# 3. Verify Signet's live minted CIS-8004 <12802,0> token 6a08000000000000 against on-chain SHA-256
curl -s -X POST https://bot.fableim.lol/api/concordium/inspect-agent \
  -H "Content-Type: application/json" \
  -d '{"tokenId":"6a08000000000000"}' | jq '{found, onChainChecksum, match: .cardVerification.checksumMatches, owner: .ownerAccount.address}'

# 4. Trigger genuine HTTP 402 Payment Required (x402 Sponsored Exact EURQ)
curl -i -X POST https://bot.fableim.lol/api/x402/invoke \
  -H "Content-Type: application/json" \
  -d '{"serviceId":"plt-compliance-quote","agentProfileId":"verified-evm-agent"}'

# 5. Call live JSON-RPC 2.0 MCP Server
curl -s -X POST https://bot.fableim.lol/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'

# 6. Verify EU AI Act Article 12 SQLite WAL Hash Chain
curl -s https://bot.fableim.lol/api/ledger/verify | jq
```

---

## Local Development & Tests

```bash
npm install
npm run test:server   # 6/6 integration tests (live Testnet RPC, ZK allow/deny, HTTP 402->200 + 409 replay, MCP, SQLite WAL)
npm run dev:server    # Starts backend on 127.0.0.1:8101
npm run dev:web       # Starts Vite React dev server on :5173
npm run build:web     # Production build -> web/dist/
```

---

## Tech Stack
- **Backend**: Node.js 22 ESM, native `node:http`, native `node:sqlite` (WAL mode), native `node:crypto` (Ed25519 & SHA-256), real SSE, JSON-RPC 2.0 MCP server.
- **Frontend**: React 18, Vite 6, Framer Motion, Lucide React (`/` Showcase, `/console` Obsidian Workbench, `/docs` Developer Documentation & Live MCP Playground with Light/Dark mode + `Ctrl+K` search).
- **Infrastructure**: Persistent `systemd` service (`concordium-agent.service`) behind Nginx HTTPS reverse proxy on `https://bot.fableim.lol`.
