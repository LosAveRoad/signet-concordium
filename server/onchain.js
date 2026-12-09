import fs from "node:fs";
import * as sdk from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { explorerLinks, TESTNET_GENESIS_HASH } from "./concordium.js";

export const DEFAULT_CONCORDIUM_KEYS_PATH = "/home/ubuntu/.secrets/concordium-testnet.json";
export const TESTNET_GRPC_HOST = "grpc.testnet.concordium.com";
export const TESTNET_GRPC_PORT = 20000;

export function createOnChainSettler({ keysPath } = {}) {
  const resolvedPath =
    keysPath === undefined
      ? process.env.CONCORDIUM_TESTNET_KEYS_PATH || DEFAULT_CONCORDIUM_KEYS_PATH
      : keysPath;

  let keyStore = null;
  if (resolvedPath) {
    try {
      if (fs.existsSync(resolvedPath)) {
        const parsed = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
        if (parsed?.provider?.accountAddress && parsed?.sponsor?.accountAddress && parsed?.sponsor?.signingKey) {
          keyStore = parsed;
        }
      }
    } catch {
      keyStore = null;
    }
  }

  let client = null;
  function getClient() {
    if (!client) {
      client = new ConcordiumGRPCNodeClient(TESTNET_GRPC_HOST, TESTNET_GRPC_PORT, credentials.createSsl());
    }
    return client;
  }

  // Per-account promise lock to serialize nonce reads & tx submission
  const accountLocks = new Map();
  function withAccountLock(accountAddress, fn) {
    const prev = accountLocks.get(accountAddress) || Promise.resolve();
    const next = prev.then(fn, fn);
    accountLocks.set(
      accountAddress,
      next.catch(() => {})
    );
    return next;
  }

  function isEnabled() {
    return Boolean(keyStore);
  }

  function getPublicSummary() {
    if (!keyStore) {
      return { enabled: false, network: "Concordium Testnet", genesisHash: TESTNET_GENESIS_HASH };
    }
    return {
      enabled: true,
      network: "Concordium Testnet",
      genesisHash: TESTNET_GENESIS_HASH,
      grpcEndpoint: `${TESTNET_GRPC_HOST}:${TESTNET_GRPC_PORT}`,
      providerAccount: keyStore.provider.accountAddress,
      providerCreationTx: keyStore.provider.creationTxHash || null,
      sponsorAccount: keyStore.sponsor.accountAddress,
      sponsorCreationTx: keyStore.sponsor.creationTxHash || null,
    };
  }

  async function waitForFinality(txHash, maxWaitMs = 12_000) {
    const c = getClient();
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const status = await c.getBlockItemStatus(txHash);
      if (status.status === "finalized") {
        const blockHash =
          status.outcome?.blockHash?.toString?.() ||
          (typeof status.outcome?.blockHash === "string" ? status.outcome.blockHash : null);
        return {
          finalized: true,
          status: "finalized",
          blockHash,
          outcome: status.outcome,
        };
      }
      if (status.status === "rejected" || status.status === "absent") {
        return {
          finalized: false,
          status: status.status,
          outcome: status.outcome || null,
        };
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    return { finalized: false, status: "committed", blockHash: null, outcome: null };
  }

  async function submitSponsoredSettlementTx({
    challengeId,
    serviceId,
    agentProfileId,
    asset,
    amountDisplay,
    ownerCommitment,
  }) {
    if (!keyStore) {
      return { enabled: false, submitted: false };
    }

    const fromAddr = keyStore.sponsor.accountAddress;
    const toAddr = keyStore.provider.accountAddress;
    const signingKey = keyStore.sponsor.signingKey;

    return withAccountLock(fromAddr, async () => {
      const c = getClient();
      const sender = sdk.AccountAddress.fromBase58(fromAddr);
      const toAddress = sdk.AccountAddress.fromBase58(toAddr);
      const nonceRes = await c.getNextAccountNonce(sender);
      const expiry = sdk.TransactionExpiry.fromDate(new Date(Date.now() + 10 * 60 * 1000));

      const memoObj = {
        p: "signet-x402",
        c: String(challengeId || "").slice(0, 28),
        s: String(serviceId || "").slice(0, 32),
        a: String(amountDisplay || `${asset}`).slice(0, 24),
        z: String(ownerCommitment || "").slice(0, 24),
      };
      const memoJson = JSON.stringify(memoObj);
      const memoBytes = Buffer.from(memoJson, "utf8");
      if (memoBytes.length > 256) {
        throw new Error(`x402 memo exceeds 256 bytes (${memoBytes.length})`);
      }

      const tx = {
        type: sdk.AccountTransactionType.TransferWithMemo,
        header: {
          sender,
          nonce: nonceRes.nonce,
          expiry,
        },
        payload: {
          amount: sdk.CcdAmount.fromMicroCcd(1000n),
          toAddress,
          memo: new sdk.DataBlob(memoBytes),
        },
      };

      const signer = sdk.buildAccountSigner(signingKey);
      const signature = await sdk.signTransaction(tx, signer);
      const txHashObj = await c.sendAccountTransaction(tx, signature);
      const txHash = txHashObj.toString ? txHashObj.toString() : String(txHashObj);
      const finality = await waitForFinality(txHashObj, 12_000);

      return {
        enabled: true,
        submitted: true,
        finalized: finality.finalized,
        chainStatus: finality.status,
        txHash,
        blockHash: finality.blockHash,
        from: fromAddr,
        to: toAddr,
        amountMicroCcd: "1000",
        amountCcd: "0.001000",
        memoJson,
        explorerTxUrl: explorerLinks.ccdscanTx(txHash),
        ccdexplorerTxUrl: explorerLinks.ccdexplorerTx(txHash),
        explorerBlockUrl: finality.blockHash ? explorerLinks.ccdscanBlock(finality.blockHash) : null,
      };
    });
  }

  function close() {
    client = null;
  }

  return {
    isEnabled,
    getPublicSummary,
    submitSponsoredSettlementTx,
    close,
  };
}
