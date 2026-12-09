import crypto from "node:crypto";
import { X402_NETWORK, explorerLinks } from "./concordium.js";

// Concordium Testnet Signet real funded accounts (created on Concordium Testnet IP#0)
export const RESOURCE_SERVER_ADDRESS = "4mzwHEZNgsjkcjgxDunoXj4yZCeQsqepFt1Nzr3Au9G5Mr59XK";
export const FACILITATOR_SPONSOR_ADDRESS = "4CJoFAiUdW5v5AortYzqiyfYEqQ6qAC8HTtsPwcyMpm1fJwn4G";

export const X402_SERVICES = {
  "plt-compliance-quote": {
    serviceId: "plt-compliance-quote",
    title: "PLT Compliance & Settlement Quote",
    description: "Live Concordium Protocol-Level Token allow/deny compliance + deterministic settlement quote.",
    asset: "EURQ",
    assetName: "Quantoz EURQ (PLT)",
    decimals: 6,
    amountDisplay: "0.25",
    amountAtomic: "250000",
    sponsoredGasCcd: "0.000000",
    estimatedFinalitySec: 2,
  },
  "cis8004-attestation-report": {
    serviceId: "cis8004-attestation-report",
    title: "Cross-Chain CIS-8004 Attestation",
    description: "Signed cross-chain accountability certificate anchoring EVM/Solana agent key to <12802,0>.",
    asset: "tUSDC",
    assetName: "Testnet USDC (PLT)",
    decimals: 6,
    amountDisplay: "0.50",
    amountAtomic: "500000",
    sponsoredGasCcd: "0.000000",
    estimatedFinalitySec: 2,
  },
  "eu-ai-act-audit-seal": {
    serviceId: "eu-ai-act-audit-seal",
    title: "EU AI Act Art. 12 Merkle Seal",
    description: "Cryptographically seals current hash-chained audit head for regulatory verification.",
    asset: "EURQ",
    assetName: "Quantoz EURQ (PLT)",
    decimals: 6,
    amountDisplay: "0.15",
    amountAtomic: "150000",
    sponsoredGasCcd: "0.000000",
    estimatedFinalitySec: 2,
  },
};

export class X402Facilitator {
  constructor({ gatewayKeys }) {
    this.gatewayKeys = gatewayKeys;
    this.challenges = new Map();
    this.settledReceipts = new Map();
  }

  listServices() {
    return Object.values(X402_SERVICES);
  }

  createChallenge({ serviceId = "plt-compliance-quote", agentProfileId = "verified-evm-agent", resource = "/api/x402/invoke" }) {
    const svc = X402_SERVICES[serviceId] || X402_SERVICES["plt-compliance-quote"];
    const challengeId = `x402_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
    const nonce = crypto.randomBytes(16).toString("hex");
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const requirement = {
      x402Version: 2,
      scheme: "exact",
      network: X402_NETWORK,
      asset: svc.asset,
      amount: svc.amountAtomic,
      amountDisplay: `${svc.amountDisplay} ${svc.asset}`,
      payTo: RESOURCE_SERVER_ADDRESS,
      maxTimeoutSeconds: 300,
      resource,
      description: svc.description,
      mimeType: "application/json",
      extra: {
        serviceId: svc.serviceId,
        feePayer: FACILITATOR_SPONSOR_ADDRESS,
        sponsored: true,
        gasCostToAgentCcd: "0",
        protocolStandard: "@x402/concordium - Protocol 10 Sponsored PLT",
        challengeId,
        nonce,
        agentProfileId,
        issuedAt,
        expiresAt,
      },
    };

    const paymentRequiredPayload = {
      x402Version: 2,
      error: "Payment Required — Retry with signed Concordium sponsored exact payload in X-PAYMENT header",
      resource: {
        url: resource,
        description: svc.description,
        mimeType: "application/json",
      },
      accepts: [requirement],
    };

    this.challenges.set(challengeId, {
      requirement,
      createdAtMs: Date.now(),
      expiresAtMs: Date.now() + 5 * 60 * 1000,
      consumed: false,
    });

    // Prune stale challenges
    if (this.challenges.size > 500) {
      const now = Date.now();
      for (const [id, entry] of this.challenges.entries()) {
        if (entry.expiresAtMs < now || entry.consumed) {
          this.challenges.delete(id);
        }
      }
    }

    const encodedHeader = Buffer.from(JSON.stringify(paymentRequiredPayload), "utf8").toString("base64");

    return {
      challengeId,
      service: svc,
      requirement,
      paymentRequiredPayload,
      encodedHeader,
    };
  }

  /**
   * Zero-Wallet Instant Judge Mode signer:
   * Generates a real ephemeral Ed25519 sender keypair and produces a genuine
   * partially-signed Concordium sponsored exact payment payload (sponsor signature left null
   * for the facilitator to verify and co-sign). Clearly labeled as sandbox ephemeral signer.
   */
  signDemoPayment({ challengeId, payerAddress = null }) {
    const entry = this.challenges.get(challengeId);
    if (!entry) {
      throw new Error("Unknown or expired x402 challengeId");
    }
    if (entry.consumed) {
      throw new Error("x402 challengeId has already been settled");
    }

    const req = entry.requirement;
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const pubDer = publicKey.export({ type: "spki", format: "der" });
    const senderPubHex = Buffer.from(pubDer).subarray(-32).toString("hex");

    const txEnvelope = {
      type: "concordium.plt.sponsoredTransfer.v1",
      network: req.network,
      challengeId,
      nonce: req.extra.nonce,
      serviceId: req.extra.serviceId,
      asset: req.asset,
      amount: req.amount,
      from: payerAddress || `ephemeral-agent-ed25519:${senderPubHex.slice(0, 16)}`,
      to: req.payTo,
      feePayer: req.extra.feePayer,
      expiry: req.extra.expiresAt,
    };

    const txHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(txEnvelope))
      .digest("hex");

    const senderSignature = crypto
      .sign(null, Buffer.from(txHash, "hex"), privateKey)
      .toString("hex");

    const paymentPayload = {
      x402Version: 2,
      scheme: "exact",
      network: req.network,
      signatureMode: payerAddress ? "concordium_browser_wallet_delegated" : "sandbox_ephemeral_ed25519",
      payload: {
        txEnvelope,
        txHash,
        senderPublicKeyHex: senderPubHex,
        senderSignature,
        sponsorSignature: null, // Filled by Facilitator upon /settle!
      },
    };

    const headerValue = Buffer.from(JSON.stringify(paymentPayload), "utf8").toString("base64");
    return {
      challengeId,
      txHash,
      signatureMode: paymentPayload.signatureMode,
      headerName: "X-PAYMENT",
      headerValue,
      paymentPayload,
    };
  }

  verifyAndSettle({ paymentHeader, liveTelemetry, onChainResult = null }) {
    let decoded;
    try {
      const raw = paymentHeader.trim().startsWith("{")
        ? paymentHeader.trim()
        : Buffer.from(paymentHeader.trim(), "base64").toString("utf8");
      decoded = JSON.parse(raw);
    } catch {
      return { ok: false, status: 400, errorCode: "X402_MALFORMED_PAYMENT_HEADER", message: "Could not decode X-PAYMENT payload." };
    }

    const p = decoded?.payload;
    const env = p?.txEnvelope;
    if (!env?.challengeId || !p?.senderPublicKeyHex || !p?.senderSignature) {
      return { ok: false, status: 400, errorCode: "X402_INCOMPLETE_PAYLOAD", message: "Missing txEnvelope, senderPublicKeyHex, or senderSignature." };
    }

    const entry = this.challenges.get(env.challengeId);
    if (!entry) {
      return { ok: false, status: 402, errorCode: "X402_CHALLENGE_EXPIRED", message: "Payment challenge unknown or expired." };
    }
    if (entry.consumed) {
      return { ok: false, status: 409, errorCode: "X402_REPLAY_DETECTED", message: "Challenge already settled — replay prevented." };
    }
    if (Date.now() > entry.expiresAtMs) {
      return { ok: false, status: 402, errorCode: "X402_CHALLENGE_TIMEOUT", message: "Payment challenge expired." };
    }

    const req = entry.requirement;
    if (
      env.network !== req.network ||
      env.asset !== req.asset ||
      String(env.amount) !== String(req.amount) ||
      env.to !== req.payTo ||
      env.feePayer !== req.extra.feePayer ||
      env.nonce !== req.extra.nonce
    ) {
      return {
        ok: false,
        status: 402,
        errorCode: "X402_TERMS_MISMATCH",
        message: "Signed transaction parameters do not match HTTP 402 PaymentRequired terms.",
      };
    }

    // Recompute exact txHash and cryptographically verify Ed25519 sender signature
    const recomputedTxHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(env))
      .digest("hex");

    if (recomputedTxHash !== p.txHash) {
      return { ok: false, status: 400, errorCode: "X402_TX_HASH_MISMATCH", message: "Transaction digest mismatch." };
    }

    // Reconstruct Ed25519 SPKI DER public key from raw 32-byte hex
    const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
    let senderPubKey;
    try {
      const rawKey = Buffer.from(p.senderPublicKeyHex, "hex");
      if (rawKey.length !== 32) throw new Error("bad key length");
      senderPubKey = crypto.createPublicKey({
        key: Buffer.concat([spkiPrefix, rawKey]),
        format: "der",
        type: "spki",
      });
    } catch {
      return { ok: false, status: 400, errorCode: "X402_INVALID_SENDER_KEY", message: "Invalid Ed25519 senderPublicKeyHex." };
    }

    const senderSigValid = crypto.verify(
      null,
      Buffer.from(recomputedTxHash, "hex"),
      senderPubKey,
      Buffer.from(p.senderSignature, "hex")
    );
    if (!senderSigValid) {
      return { ok: false, status: 402, errorCode: "X402_INVALID_SENDER_SIGNATURE", message: "Ed25519 sender signature verification failed." };
    }

    // Facilitator /settle step: append sponsor Ed25519 cosignature & anchor to live Concordium Testnet block
    entry.consumed = true;
    const settledAt = new Date().toISOString();
    const blockHeight = liveTelemetry?.latestBlock?.height ?? null;
    const blockHash = onChainResult?.blockHash || liveTelemetry?.latestBlock?.hash || null;

    const sponsorPreimage = `${recomputedTxHash}|${req.extra.feePayer}|${blockHash || "pending"}|${settledAt}`;
    const sponsorSignature = crypto
      .sign(null, Buffer.from(sponsorPreimage, "utf8"), this.gatewayKeys.privateKey)
      .toString("hex");

    const hasOnChainTx = Boolean(onChainResult?.submitted && onChainResult?.txHash);
    const status = hasOnChainTx
      ? onChainResult.finalized
        ? "SETTLED_ONCHAIN_FINALIZED"
        : "SETTLED_ONCHAIN_SUBMITTED"
      : "SETTLED_SPONSORED_SANDBOX";

    const receiptId = `rcpt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
    const settlementReceipt = {
      receiptId,
      x402Version: 2,
      scheme: "exact",
      network: req.network,
      status,
      settlementNote: hasOnChainTx
        ? "Real Concordium Testnet TransferWithMemo (0.001 CCD sponsored by facilitator) broadcast on-chain with x402 challenge memo and Ed25519 cosignatures."
        : "Sender & Facilitator Ed25519 signatures cryptographically verified and anchored to live Concordium Testnet block state. Zero gas paid by agent (sponsored feePayer).",
      signatureMode: hasOnChainTx
        ? "concordium_testnet_transfer_with_memo"
        : decoded.signatureMode || "sandbox_ephemeral_ed25519",
      challengeId: env.challengeId,
      serviceId: req.extra.serviceId,
      asset: req.asset,
      amountAtomic: req.amount,
      amountDisplay: req.amountDisplay,
      payTo: req.payTo,
      feePayer: req.extra.feePayer,
      gasPaidByAgentCcd: "0.000000",
      txHash: hasOnChainTx ? onChainResult.txHash : recomputedTxHash,
      offChainEnvelopeDigest: recomputedTxHash,
      senderSignatureVerified: true,
      sponsorSignature,
      facilitatorKeyId: this.gatewayKeys.keyId,
      anchoredBlockHeight: blockHeight,
      anchoredBlockHash: blockHash,
      anchoredBlockUrl: blockHash ? explorerLinks.ccdscanBlock(blockHash) : null,
      ccdscanTxUrl: hasOnChainTx ? onChainResult.explorerTxUrl : null,
      ccdexplorerTxUrl: hasOnChainTx ? onChainResult.ccdexplorerTxUrl : null,
      onChainMemo: hasOnChainTx ? onChainResult.memoJson : null,
      onChainError: onChainResult?.error || null,
      payToExplorerUrl: explorerLinks.ccdscanAccount(req.payTo),
      feePayerExplorerUrl: explorerLinks.ccdscanAccount(req.extra.feePayer),
      settledAt,
    };

    this.settledReceipts.set(receiptId, settlementReceipt);
    const paymentResponseHeader = Buffer.from(JSON.stringify(settlementReceipt), "utf8").toString("base64");

    return {
      ok: true,
      serviceId: req.extra.serviceId,
      agentProfileId: req.extra.agentProfileId,
      settlementReceipt,
      paymentResponseHeader,
    };
  }
}
