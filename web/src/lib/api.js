export async function apiGet(path) {
  const t0 = performance.now();
  const res = await fetch(path, { cache: "no-store" });
  const data = await res.json();
  return { status: res.status, ok: res.ok, headers: res.headers, data, ms: Math.round(performance.now() - t0) };
}

export async function apiPost(path, body = {}, extraHeaders = {}) {
  const t0 = performance.now();
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { status: res.status, ok: res.ok, headers: res.headers, data, ms: Math.round(performance.now() - t0) };
}

export function detectConcordiumWallet() {
  if (typeof window === "undefined") return { installed: false, provider: null };
  const provider = window.concordium || null;
  return { installed: Boolean(provider), provider };
}

export async function connectConcordiumWallet() {
  const { installed, provider } = detectConcordiumWallet();
  if (!installed || !provider) {
    return { connected: false, reason: "Concordium Browser Wallet extension not detected" };
  }
  try {
    const account = await provider.connect();
    return { connected: Boolean(account), account: account || null };
  } catch (err) {
    return { connected: false, reason: err?.message || "Connection rejected" };
  }
}

export function subscribeSse(onEvent, onStatus) {
  const es = new EventSource("/api/stream");
  es.onopen = () => onStatus?.("connected");
  es.onerror = () => onStatus?.("reconnecting");

  const types = [
    "connected",
    "trust_gate",
    "x402_challenge",
    "x402_settled",
    "x402_blocked",
    "cis8004_inspect",
    "mcp_call",
    "heartbeat",
  ];
  for (const t of types) {
    es.addEventListener(t, (ev) => {
      try {
        onEvent(t, JSON.parse(ev.data));
      } catch {
        // ignore parse errors
      }
    });
  }
  return () => es.close();
}

export function shortHash(value, head = 8, tail = 6) {
  if (!value) return "—";
  const s = String(value);
  if (s.length <= head + tail + 3) return s;
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
}
