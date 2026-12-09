import crypto from "node:crypto";

export const CCDSCAN_GQL = "https://api-ccdscan-fungy.testnet.concordium.com/api/graphql";
export const WALLET_PROXY = "https://wallet-proxy.testnet.concordium.com";
export const TESTNET_GENESIS_HASH =
  "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";
export const CAIP2_CHAIN = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
export const X402_NETWORK = "concordium:4221332d34e1694168c2a0c0b3fd0f27";

export const CIS8004_CONTRACT = {
  name: "CIS-8004 Agent Registry",
  index: 12802,
  subIndex: 0,
  address: "<12802,0>",
};

export const CIS8_CONTRACT = {
  name: "CIS-8 External Key Registry",
  index: 12801,
  subIndex: 0,
  address: "<12801,0>",
};

export const explorerLinks = {
  ccdscanContract: (index, subIndex = 0) =>
    `https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=${index}&dcontractAddressSubIndex=${subIndex}`,
  ccdexplorerContract: (index, subIndex = 0) =>
    `https://ccdexplorer.io/testnet/instance/${index}/${subIndex}`,
  ccdscanBlock: (hash) =>
    `https://testnet.ccdscan.io/?dcount=1&dentity=block&dhash=${encodeURIComponent(hash)}`,
  ccdscanTx: (hash) =>
    `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${encodeURIComponent(hash)}`,
  ccdexplorerTx: (hash) =>
    `https://ccdexplorer.io/testnet/transaction/${encodeURIComponent(hash)}`,
  ccdscanAccount: (address) =>
    `https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=${encodeURIComponent(address)}`,
  ccdexplorerAccount: (address) =>
    `https://ccdexplorer.io/testnet/account/${encodeURIComponent(address)}`,
};

const TELEMETRY_TTL_MS = 12_000;
let telemetryCache = { ts: 0, data: null };
let agentsCache = { ts: 0, data: null };

async function fetchJson(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function queryGql(query, variables = {}) {
  const json = await fetchJson(CCDSCAN_GQL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (json.errors?.length) {
    throw new Error(json.errors[0].message || "GraphQL error");
  }
  return json.data;
}

function isSafeExternalUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith(".local")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function getLiveTelemetry(force = false) {
  const now = Date.now();
  if (!force && telemetryCache.data && now - telemetryCache.ts < TELEMETRY_TTL_MS) {
    return { ...telemetryCache.data, cached: true };
  }

  const gqlQuery = `{
    blocks(first: 5) {
      nodes {
        blockHash
        blockHeight
        blockSlotTime
        transactionCount
      }
    }
    cis8004: contract(contractAddressIndex: 12802, contractAddressSubIndex: 0) {
      contractAddress
      creator { asString }
      blockHeight
      blockSlotTime
      transactionHash
      tokens(take: 6) {
        totalCount
        items {
          tokenId
          tokenAddress
          totalSupply
        }
      }
      contractEvents(take: 3) {
        totalCount
        items {
          transactionHash
          blockSlotTime
        }
      }
    }
    cis8: contract(contractAddressIndex: 12801, contractAddressSubIndex: 0) {
      contractAddress
      creator { asString }
      blockHeight
      blockSlotTime
      transactionHash
      contractEvents(take: 3) {
        totalCount
        items {
          transactionHash
          blockSlotTime
        }
      }
    }
  }`;

  const [gqlRes, healthRes, pltRes, ipRes] = await Promise.allSettled([
    queryGql(gqlQuery),
    fetchJson(`${WALLET_PROXY}/v0/health`),
    fetchJson(`${WALLET_PROXY}/v0/plt/tokens`),
    fetchJson(`${WALLET_PROXY}/v0/ip_info`),
  ]);

  const gql = gqlRes.status === "fulfilled" ? gqlRes.value : null;
  const health = healthRes.status === "fulfilled" ? healthRes.value : null;
  const pltsRaw = pltRes.status === "fulfilled" && Array.isArray(pltRes.value) ? pltRes.value : [];
  const ipsRaw = ipRes.status === "fulfilled" && Array.isArray(ipRes.value) ? ipRes.value : [];

  const blocks = gql?.blocks?.nodes || [];
  const latestBlock = blocks[0] || null;

  const preferredOrder = ["EURQ", "VCHF", "tUSDC", "USDT", "hh-KYAJPY", "t-USD"];
  const pltsMapped = pltsRaw.map((t) => {
    const ts = t.tokenState || {};
    const ms = ts.moduleState || {};
    return {
      tokenId: t.tokenId,
      name: ms.name || t.tokenId,
      decimals: ts.decimals ?? 6,
      allowList: Boolean(ms.allowList),
      denyList: Boolean(ms.denyList),
      mintable: Boolean(ms.mintable),
      burnable: Boolean(ms.burnable),
      paused: Boolean(ms.paused),
      totalSupply: ts.totalSupply?.value || "0",
    };
  });

  const featuredPlts = [
    ...preferredOrder
      .map((id) => pltsMapped.find((p) => p.tokenId === id))
      .filter(Boolean),
    ...pltsMapped.filter((p) => !preferredOrder.includes(p.tokenId)).slice(0, 4),
  ].slice(0, 6);

  const identityProviders = ipsRaw.map((ip) => ({
    id: ip.ipInfo?.ipIdentity,
    name: ip.ipInfo?.ipDescription?.name || `IDP #${ip.ipInfo?.ipIdentity}`,
    url: ip.ipInfo?.ipDescription?.url || "",
    anonymityRevokers: Object.keys(ip.arsInfos || {}).map((k) => ({
      id: Number(k),
      name: ip.arsInfos[k]?.arDescription?.name || `AR ${k}`,
    })),
  }));

  const cis8004 = gql?.cis8004;
  const cis8 = gql?.cis8;

  const data = {
    live: Boolean(latestBlock || health?.healthy),
    source: "concordium-testnet-live",
    fetchedAt: new Date().toISOString(),
    cached: false,
    network: {
      name: "Concordium Testnet",
      caip2: CAIP2_CHAIN,
      x402Network: X402_NETWORK,
      genesisHash: TESTNET_GENESIS_HASH,
      walletProxyHealthy: Boolean(health?.healthy),
      walletProxyVersion: health?.version || null,
      lastFinalTime: health?.lastFinalTime || latestBlock?.blockSlotTime || null,
      grpcEndpoint: "grpc.testnet.concordium.com:20000",
    },
    latestBlock: latestBlock
      ? {
          height: latestBlock.blockHeight,
          hash: latestBlock.blockHash,
          slotTime: latestBlock.blockSlotTime,
          transactionCount: latestBlock.transactionCount,
          ccdscanUrl: explorerLinks.ccdscanBlock(latestBlock.blockHash),
        }
      : null,
    recentBlocks: blocks.map((b) => ({
      height: b.blockHeight,
      hash: b.blockHash,
      slotTime: b.blockSlotTime,
      transactionCount: b.transactionCount,
      ccdscanUrl: explorerLinks.ccdscanBlock(b.blockHash),
    })),
    contracts: {
      cis8004: {
        ...CIS8004_CONTRACT,
        registeredAgents: cis8004?.tokens?.totalCount ?? null,
        totalEvents: cis8004?.contractEvents?.totalCount ?? null,
        creator: cis8004?.creator?.asString ?? null,
        deployedBlock: cis8004?.blockHeight ?? null,
        deployedTx: cis8004?.transactionHash ?? null,
        deployedAt: cis8004?.blockSlotTime ?? null,
        latestEventTx: cis8004?.contractEvents?.items?.[0]?.transactionHash ?? null,
        latestEventAt: cis8004?.contractEvents?.items?.[0]?.blockSlotTime ?? null,
        ccdscanUrl: explorerLinks.ccdscanContract(12802, 0),
        ccdexplorerUrl: explorerLinks.ccdexplorerContract(12802, 0),
        deployTxUrl: cis8004?.transactionHash
          ? explorerLinks.ccdscanTx(cis8004.transactionHash)
          : null,
      },
      cis8: {
        ...CIS8_CONTRACT,
        totalBindings: cis8?.contractEvents?.totalCount ?? null,
        creator: cis8?.creator?.asString ?? null,
        deployedBlock: cis8?.blockHeight ?? null,
        deployedTx: cis8?.transactionHash ?? null,
        deployedAt: cis8?.blockSlotTime ?? null,
        latestEventTx: cis8?.contractEvents?.items?.[0]?.transactionHash ?? null,
        latestEventAt: cis8?.contractEvents?.items?.[0]?.blockSlotTime ?? null,
        ccdscanUrl: explorerLinks.ccdscanContract(12801, 0),
        ccdexplorerUrl: explorerLinks.ccdexplorerContract(12801, 0),
        deployTxUrl: cis8?.transactionHash
          ? explorerLinks.ccdscanTx(cis8.transactionHash)
          : null,
      },
    },
    plts: {
      totalCount: pltsMapped.length,
      featured: featuredPlts,
    },
    identityLayer: {
      providerCount: identityProviders.length,
      providers: identityProviders,
    },
    errors: [
      gqlRes.status === "rejected" ? `ccdscan: ${gqlRes.reason?.message}` : null,
      healthRes.status === "rejected" ? `wallet-proxy-health: ${healthRes.reason?.message}` : null,
      pltRes.status === "rejected" ? `wallet-proxy-plt: ${pltRes.reason?.message}` : null,
      ipRes.status === "rejected" ? `wallet-proxy-ip: ${ipRes.reason?.message}` : null,
    ].filter(Boolean),
  };

  if (data.live) {
    telemetryCache = { ts: now, data };
  }
  return data;
}

const FEATURED_TESTNET_TOKEN_IDS = [
  "6a08000000000000",
  "5a00000000000000",
  "5b00000000000000",
  "5c00000000000000",
  "5d00000000000000",
  "1307000000000000",
];

export async function getLiveRegisteredAgents() {
  const now = Date.now();
  if (agentsCache.data && now - agentsCache.ts < 30_000) {
    return agentsCache.data;
  }

  let onChainMeta = [];
  try {
    const res = await fetchJson(
      `${WALLET_PROXY}/v0/CIS2TokenMetadata/12802/0?tokenId=${FEATURED_TESTNET_TOKEN_IDS.join(",")}`,
      {},
      7000
    );
    onChainMeta = (res.metadata || []).map((m) => ({
      tokenId: m.tokenId,
      contract: "<12802,0>",
      metadataUrl: m.metadataURL || null,
      onChainSha256: m.metadataChecksum || null,
      source: "concordium-testnet-cis8004",
      ccdscanUrl: explorerLinks.ccdscanContract(12802, 0),
      ccdexplorerUrl: explorerLinks.ccdexplorerContract(12802, 0),
    }));
  } catch {
    onChainMeta = [];
  }

  const result = {
    contract: "<12802,0>",
    fetchedAt: new Date().toISOString(),
    agents: onChainMeta,
  };
  if (onChainMeta.length > 0) {
    agentsCache = { ts: now, data: result };
  }
  return result;
}

export async function inspectAccount(address) {
  const clean = String(address || "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{48,56}$/.test(clean)) {
    throw new Error("Invalid Concordium Base58 account address format");
  }
  const data = await queryGql(
    `query ($addr: AccountAddress!) {
      accountByAddress(accountAddress: $addr) {
        address { asString }
        amount
        createdAt
        transactionCount
      }
    }`,
    { addr: clean }
  );
  const acc = data?.accountByAddress;
  if (!acc) {
    return {
      found: false,
      address: clean,
      network: "Concordium Testnet",
      ccdscanUrl: explorerLinks.ccdscanAccount(clean),
      ccdexplorerUrl: explorerLinks.ccdexplorerAccount(clean),
    };
  }
  return {
    found: true,
    live: true,
    network: "Concordium Testnet",
    address: acc.address?.asString || clean,
    balanceMicroCcd: acc.amount,
    balanceCcd: Number(acc.amount || 0) / 1_000_000,
    createdAt: acc.createdAt,
    transactionCount: acc.transactionCount,
    ccdscanUrl: explorerLinks.ccdscanAccount(clean),
    ccdexplorerUrl: explorerLinks.ccdexplorerAccount(clean),
  };
}

export async function inspectCis8004Token(tokenIdRaw) {
  const tokenId = String(tokenIdRaw || "5a00000000000000").trim().toLowerCase();
  if (!/^[0-9a-f]{2,64}$/.test(tokenId)) {
    throw new Error("Invalid CIS-8004 hex tokenId");
  }

  const metaRes = await fetchJson(
    `${WALLET_PROXY}/v0/CIS2TokenMetadata/12802/0?tokenId=${encodeURIComponent(tokenId)}`,
    {},
    8000
  );
  const item = metaRes?.metadata?.[0];
  if (!item) {
    return {
      found: false,
      tokenId,
      contract: "<12802,0>",
      ccdscanUrl: explorerLinks.ccdscanContract(12802, 0),
    };
  }

  const metadataUrl = item.metadataURL || "";
  const onChainChecksum = (item.metadataChecksum || "").toLowerCase();
  let cardFetch = {
    fetched: false,
    computedSha256: null,
    checksumMatches: false,
    agentCard: null,
    error: null,
  };
  let ownerAccount = null;

  if (metadataUrl && isSafeExternalUrl(metadataUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(metadataUrl, { signal: controller.signal });
        const rawText = await res.text();
        const computedSha256 = crypto
          .createHash("sha256")
          .update(rawText, "utf8")
          .digest("hex");
        let parsed = null;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }
        cardFetch = {
          fetched: res.ok,
          httpStatus: res.status,
          computedSha256,
          checksumMatches: Boolean(onChainChecksum && computedSha256 === onChainChecksum),
          agentCard: parsed,
          error: res.ok ? null : `Remote agent card returned HTTP ${res.status}`,
        };

        const ownerAddr =
          parsed?.concordium?.owner?.account || parsed?.concordium?.agentWallet || null;
        if (ownerAddr) {
          try {
            ownerAccount = await inspectAccount(ownerAddr);
          } catch (accErr) {
            ownerAccount = { found: false, address: ownerAddr, error: accErr.message };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      cardFetch.error = err.message;
    }
  } else if (metadataUrl) {
    cardFetch.error = "Metadata URL blocked by external HTTPS safety policy";
  }

  return {
    found: true,
    live: true,
    source: "concordium-testnet-cis8004",
    contract: "<12802,0>",
    tokenId,
    metadataUrl,
    onChainChecksum,
    cardVerification: cardFetch,
    ownerAccount,
    explorer: {
      cis8004Ccdscan: explorerLinks.ccdscanContract(12802, 0),
      cis8004Ccdexplorer: explorerLinks.ccdexplorerContract(12802, 0),
      ownerCcdscan: ownerAccount?.ccdscanUrl || null,
      ownerCcdexplorer: ownerAccount?.ccdexplorerUrl || null,
    },
    verifiedAt: new Date().toISOString(),
  };
}
