export interface TokenSocial {
  platform: string;
  handle: string;
}

export interface TokenSnapshot {
  mint: string;
  name: string;
  symbol: string;
  logo?: string;
  pairAddress?: string;
  dexId?: string;
  priceUsd?: number;
  change24h?: number;
  marketCap?: number;
  fdv?: number;
  liquidityUsd?: number;
  volume24h?: number;
  buys24h?: number;
  sells24h?: number;
  pairCreatedAt?: number;
  description?: string;
  socials: TokenSocial[];
  websites: string[];
  source: "dexscreener" | "pumpfun";
}

export interface ProfileHit {
  mint: string;
  description?: string;
  icon?: string;
  links: Array<{ type?: string; label?: string; url?: string }>;
}

const QUOTE_MINTS = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

interface DexPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: { h24?: { buys?: number; sells?: number } };
  volume?: { h24?: number };
  priceChange?: { h24?: number } | null;
  liquidity?: { usd?: number } | null;
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: {
    imageUrl?: string;
    websites?: Array<{ url?: string }>;
    socials?: Array<{ platform?: string; handle?: string }>;
  };
}

export function normalizeDexPair(input: unknown): TokenSnapshot | null {
  if (!input || typeof input !== "object") return null;
  const pair = input as DexPair;
  if (pair.chainId && pair.chainId !== "solana") return null;
  const mint = pair.baseToken?.address?.trim() ?? "";
  if (!mint || QUOTE_MINTS.has(mint)) return null;
  const price = pair.priceUsd != null ? Number(pair.priceUsd) : undefined;
  return {
    mint,
    name: pair.baseToken?.name?.trim() || "Unknown",
    symbol: pair.baseToken?.symbol?.trim() || "—",
    logo: pair.info?.imageUrl,
    pairAddress: pair.pairAddress,
    dexId: pair.dexId,
    priceUsd: numberOrUndefined(price),
    change24h: numberOrUndefined(pair.priceChange?.h24),
    marketCap: numberOrUndefined(pair.marketCap),
    fdv: numberOrUndefined(pair.fdv),
    liquidityUsd: numberOrUndefined(pair.liquidity?.usd),
    volume24h: numberOrUndefined(pair.volume?.h24),
    buys24h: numberOrUndefined(pair.txns?.h24?.buys),
    sells24h: numberOrUndefined(pair.txns?.h24?.sells),
    pairCreatedAt: numberOrUndefined(pair.pairCreatedAt),
    socials: (pair.info?.socials ?? [])
      .filter((social) => social.handle)
      .map((social) => ({ platform: social.platform || "social", handle: social.handle || "" })),
    websites: (pair.info?.websites ?? []).map((site) => site.url).filter((url): url is string => Boolean(url)),
    source: "dexscreener",
  };
}

export function pickBestPairs(pairs: TokenSnapshot[]): TokenSnapshot[] {
  const byMint = new Map<string, TokenSnapshot>();
  for (const pair of pairs) {
    const current = byMint.get(pair.mint);
    if (!current || (pair.liquidityUsd ?? 0) > (current.liquidityUsd ?? 0)) byMint.set(pair.mint, pair);
  }
  return [...byMint.values()];
}

export function pairsFromDexPayload(payload: unknown): TokenSnapshot[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { pairs?: unknown[] }).pairs)
      ? (payload as { pairs: unknown[] }).pairs
      : [];
  return pickBestPairs(list.map(normalizeDexPair).filter((pair): pair is TokenSnapshot => Boolean(pair)));
}

export function normalizeProfile(input: unknown): ProfileHit | null {
  if (!input || typeof input !== "object") return null;
  const row = input as { chainId?: string; tokenAddress?: string; description?: string; icon?: string; links?: ProfileHit["links"] };
  if (row.chainId && row.chainId !== "solana") return null;
  if (!row.tokenAddress) return null;
  return {
    mint: row.tokenAddress,
    description: row.description || undefined,
    icon: row.icon,
    links: Array.isArray(row.links) ? row.links : [],
  };
}

export function mergeProfile(token: TokenSnapshot, profile?: ProfileHit): TokenSnapshot {
  if (!profile) return token;
  const websites = [...token.websites];
  const socials = [...token.socials];
  for (const link of profile.links) {
    if (!link.url) continue;
    const platform = `${link.type || ""} ${link.label || ""}`.toLowerCase();
    if (/twitter|x\.com|\bx\b/.test(platform) || /x\.com|twitter\.com/.test(link.url)) {
      socials.push({ platform: "twitter", handle: link.url });
    } else {
      websites.push(link.url);
    }
  }
  return {
    ...token,
    logo: token.logo || profile.icon,
    description: token.description || profile.description,
    socials,
    websites,
  };
}

interface PumpCoin {
  mint?: string;
  name?: string;
  symbol?: string;
  description?: string;
  image_uri?: string;
  twitter?: string;
  website?: string;
  created_timestamp?: number;
  usd_market_cap?: number;
  complete?: boolean;
  reply_count?: number;
}

export function normalizePumpCoin(input: unknown): TokenSnapshot | null {
  if (!input || typeof input !== "object") return null;
  const coin = input as PumpCoin;
  if (!coin.mint || !coin.symbol) return null;
  const socials: TokenSocial[] = [];
  if (coin.twitter) socials.push({ platform: "twitter", handle: coin.twitter });
  return {
    mint: coin.mint,
    name: coin.name?.trim() || "Unknown",
    symbol: coin.symbol.trim(),
    logo: coin.image_uri,
    dexId: coin.complete ? "pumpswap" : "pumpfun",
    marketCap: numberOrUndefined(coin.usd_market_cap),
    pairCreatedAt: timestampMs(coin.created_timestamp),
    description: coin.description,
    socials,
    websites: coin.website ? [coin.website] : [],
    source: "pumpfun",
  };
}

export function tokenMatchesTerm(token: TokenSnapshot, term: string): boolean {
  const needle = term.trim().toLowerCase().replace(/^[@#$]/, "");
  if (needle.length < 2) return false;
  const name = token.name.toLowerCase();
  const symbol = token.symbol.toLowerCase();
  const description = (token.description || "").toLowerCase();
  if (symbol === needle) return true;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
  return word.test(name) || word.test(description);
}

function timestampMs(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return value > 1e12 ? value : value * 1000;
}

function numberOrUndefined(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value;
}
