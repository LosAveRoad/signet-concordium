import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const GENESIS_HASH = "0".repeat(64);

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

export function loadOrCreateGatewayKeys(keysPath) {
  fs.mkdirSync(path.dirname(keysPath), { recursive: true });
  if (fs.existsSync(keysPath)) {
    const saved = JSON.parse(fs.readFileSync(keysPath, "utf8"));
    return {
      publicKey: crypto.createPublicKey(saved.publicKeyPem),
      privateKey: crypto.createPrivateKey(saved.privateKeyPem),
      publicKeyHex: saved.publicKeyHex,
      keyId: saved.keyId,
    };
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const der = publicKey.export({ type: "spki", format: "der" });
  const publicKeyHex = Buffer.from(der).subarray(-32).toString("hex");
  const keyId = `signet-ed25519-${publicKeyHex.slice(0, 12)}`;
  fs.writeFileSync(
    keysPath,
    JSON.stringify({ keyId, publicKeyHex, publicKeyPem, privateKeyPem }, null, 2),
    { mode: 0o600 }
  );
  return { publicKey, privateKey, publicKeyHex, keyId };
}

export class AuditLedger {
  constructor({ dbPath, keys }) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.dbPath = dbPath;
    this.keys = keys;
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_entries (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_id TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL,
        event_type TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        owner_commitment TEXT NOT NULL,
        verdict TEXT NOT NULL,
        reason_code TEXT NOT NULL,
        concordium_block_height INTEGER,
        concordium_block_hash TEXT,
        payload_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        entry_hash TEXT NOT NULL,
        attestation_sig TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_entries(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_entries(event_type);
    `);

    this._insertStmt = this.db.prepare(`
      INSERT INTO audit_entries (
        entry_id, created_at, event_type, agent_id, owner_commitment,
        verdict, reason_code, concordium_block_height, concordium_block_hash,
        payload_json, prev_hash, entry_hash, attestation_sig
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  _computeEntryHash(record) {
    const preimage = [
      record.entry_id,
      record.created_at,
      record.event_type,
      record.agent_id,
      record.owner_commitment,
      record.verdict,
      record.reason_code,
      String(record.concordium_block_height ?? ""),
      String(record.concordium_block_hash ?? ""),
      record.payload_json,
      record.prev_hash,
    ].join("|");
    return crypto.createHash("sha256").update(preimage, "utf8").digest("hex");
  }

  append({
    eventType,
    agentId,
    ownerCommitment,
    verdict,
    reasonCode,
    concordiumBlockHeight = null,
    concordiumBlockHash = null,
    payload = {},
  }) {
    const last = this.db
      .prepare("SELECT entry_hash FROM audit_entries ORDER BY seq DESC LIMIT 1")
      .get();
    const prevHash = last?.entry_hash || GENESIS_HASH;
    const entryId = `art12_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
    const createdAt = new Date().toISOString();
    const payloadJson = canonicalJson(payload);

    const record = {
      entry_id: entryId,
      created_at: createdAt,
      event_type: String(eventType),
      agent_id: String(agentId),
      owner_commitment: String(ownerCommitment),
      verdict: String(verdict),
      reason_code: String(reasonCode),
      concordium_block_height: concordiumBlockHeight ?? null,
      concordium_block_hash: concordiumBlockHash ?? null,
      payload_json: payloadJson,
      prev_hash: prevHash,
    };

    const entryHash = this._computeEntryHash(record);
    const sig = crypto
      .sign(null, Buffer.from(entryHash, "hex"), this.keys.privateKey)
      .toString("hex");

    const info = this._insertStmt.run(
      record.entry_id,
      record.created_at,
      record.event_type,
      record.agent_id,
      record.owner_commitment,
      record.verdict,
      record.reason_code,
      record.concordium_block_height,
      record.concordium_block_hash,
      record.payload_json,
      record.prev_hash,
      entryHash,
      sig
    );

    return {
      seq: Number(info.lastInsertRowid),
      entryId: record.entry_id,
      createdAt: record.created_at,
      eventType: record.event_type,
      agentId: record.agent_id,
      ownerCommitment: record.owner_commitment,
      verdict: record.verdict,
      reasonCode: record.reason_code,
      concordiumBlockHeight: record.concordium_block_height,
      concordiumBlockHash: record.concordium_block_hash,
      payload,
      prevHash: record.prev_hash,
      entryHash,
      attestationSig: sig,
      verifierKeyId: this.keys.keyId,
    };
  }

  list(limit = 30) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 30));
    const rows = this.db
      .prepare("SELECT * FROM audit_entries ORDER BY seq DESC LIMIT ?")
      .all(safeLimit);
    return rows.map((r) => ({
      seq: r.seq,
      entryId: r.entry_id,
      createdAt: r.created_at,
      eventType: r.event_type,
      agentId: r.agent_id,
      ownerCommitment: r.owner_commitment,
      verdict: r.verdict,
      reasonCode: r.reason_code,
      concordiumBlockHeight: r.concordium_block_height,
      concordiumBlockHash: r.concordium_block_hash,
      payload: JSON.parse(r.payload_json),
      prevHash: r.prev_hash,
      entryHash: r.entry_hash,
      attestationSig: r.attestation_sig,
    }));
  }

  stats() {
    const row = this.db
      .prepare("SELECT COUNT(*) as total, MAX(seq) as maxSeq FROM audit_entries")
      .get();
    const head = this.db
      .prepare("SELECT entry_hash, created_at FROM audit_entries ORDER BY seq DESC LIMIT 1")
      .get();
    return {
      totalEntries: Number(row?.total || 0),
      headSeq: Number(row?.maxSeq || 0),
      headHash: head?.entry_hash || GENESIS_HASH,
      lastEventAt: head?.created_at || null,
      journalMode: "WAL",
    };
  }

  verifyChain() {
    const rows = this.db.prepare("SELECT * FROM audit_entries ORDER BY seq ASC").all();
    let expectedPrev = GENESIS_HASH;
    for (const r of rows) {
      if (r.prev_hash !== expectedPrev) {
        return {
          valid: false,
          totalEntries: rows.length,
          brokenAtSeq: r.seq,
          reason: "PREV_HASH_MISMATCH",
          checkedAt: new Date().toISOString(),
        };
      }
      const recomputed = this._computeEntryHash(r);
      if (recomputed !== r.entry_hash) {
        return {
          valid: false,
          totalEntries: rows.length,
          brokenAtSeq: r.seq,
          reason: "ENTRY_HASH_TAMPERED",
          checkedAt: new Date().toISOString(),
        };
      }
      const sigOk = crypto.verify(
        null,
        Buffer.from(r.entry_hash, "hex"),
        this.keys.publicKey,
        Buffer.from(r.attestation_sig, "hex")
      );
      if (!sigOk) {
        return {
          valid: false,
          totalEntries: rows.length,
          brokenAtSeq: r.seq,
          reason: "ED25519_SIGNATURE_INVALID",
          checkedAt: new Date().toISOString(),
        };
      }
      expectedPrev = r.entry_hash;
    }

    return {
      valid: true,
      standard: "EU-AI-ACT-ARTICLE-12",
      hashAlgorithm: "SHA-256",
      signatureAlgorithm: "Ed25519",
      verifierKeyId: this.keys.keyId,
      verifierPublicKeyHex: this.keys.publicKeyHex,
      totalEntries: rows.length,
      genesisHash: GENESIS_HASH,
      headHash: expectedPrev,
      brokenAtSeq: null,
      checkedAt: new Date().toISOString(),
    };
  }

  exportBundle() {
    const verification = this.verifyChain();
    const entries = this.list(200).reverse();
    return {
      schema: "signet.eu-ai-act.article12.bundle/v1",
      exportedAt: new Date().toISOString(),
      regulation: "Regulation (EU) 2024/1689 — Article 12 Record-Keeping",
      privacyGuarantee:
        "Zero PII stored. Human accountability references salted Concordium Web3 ID ZK commitments only.",
      verification,
      entries,
    };
  }

  close() {
    this.db.close();
  }
}
