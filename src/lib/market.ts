import { createGate, createTtlCache, fetchPublicJson, httpStatus } from "./net";
import {
  mergeProfile,
  normalizeProfile,
  normalizePumpCoin,
  pairsFromDexPayload,
  pickBestPairs,
  tokenMatchesTerm,
  type ProfileHit,
  type TokenSnapshot,
} from "./pairs";

export interface MarketStatus {
  dexscreener: "ok" | "error";
  pump: string;
}

export interface MarketClient {
  search(term: string): Promise<TokenSnapshot[]>;
  tokens(mints: string[]): Promise<TokenSnapshot[]>;
  latestProfiles(): Promise<ProfileHit[]>;
  pumpCoins(term?: string): Promise<TokenSnapshot[]>;
  status(): MarketStatus;
}

const SEARCH_GAP = 350;
const PROFILE_TTL = 90_000;
const SEARCH_TTL = 10 * 60_000;
const TOKEN_TTL = 3 * 60_000;

export function createMarketClient(fetchImpl: typeof fetch): MarketClient {
  const searchGate = createGate(SEARCH_GAP);
  const slowGate = createGate(1200);
  const searchCache = createTtlCache<TokenSnapshot[]>(SEARCH_TTL);
  const tokenCache = createTtlCache<TokenSnapshot>(TOKEN_TTL);
  const profileCache = createTtlCache<ProfileHit[]>(PROFILE_TTL, 4);
  let dexState: MarketStatus["dexscreener"] = "ok";
  let pumpMessage = "pump.fun feed has not been requested yet.";
  let pumpOpenUntil = 0;
  let pumpCache: { at: number; coins: TokenSnapshot[] } | null = null;

  async function search(term: string): Promise<TokenSnapshot[]> {
    const key = term.trim().toLowerCase().slice(0, 40);
    if (!key) return [];
    const cached = searchCache.get(key);
    if (cached) return cached;
    try {
      const payload = await searchGate(() =>
        fetchPublicJson(fetchImpl, `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(key)}`),
      );
      const pairs = pairsFromDexPayload(payload);
      searchCache.set(key, pairs);
      for (const pair of pairs) tokenCache.set(pair.mint, pair);
      dexState = "ok";
      return pairs;
    } catch {
      dexState = "error";
      return [];
    }
  }

  async function tokens(mints: string[]): Promise<TokenSnapshot[]> {
    const unique = [...new Set(mints.map((mint) => mint.trim()).filter(Boolean))].slice(0, 30);
    const missing = unique.filter((mint) => !tokenCache.get(mint));
    if (missing.length) {
      try {
        const payload = await searchGate(() =>
          fetchPublicJson(fetchImpl, `https://api.dexscreener.com/tokens/v1/solana/${missing.join(",")}`),
        );
        const pairs = pairsFromDexPayload(payload);
        for (const pair of pairs) tokenCache.set(pair.mint, pair);
        dexState = "ok";
      } catch {
        try {
          const payload = await searchGate(() =>
            fetchPublicJson(fetchImpl, `https://api.dexscreener.com/latest/dex/tokens/${missing.join(",")}`),
          );
          for (const pair of pairsFromDexPayload(payload)) tokenCache.set(pair.mint, pair);
          dexState = "ok";
        } catch {
          dexState = "error";
        }
      }
    }
    return unique.map((mint) => tokenCache.get(mint)).filter((pair): pair is TokenSnapshot => Boolean(pair));
  }

  async function latestProfiles(): Promise<ProfileHit[]> {
    const cached = profileCache.get("latest");
    if (cached) return cached;
    try {
      const payload = await slowGate(() => fetchPublicJson(fetchImpl, "https://api.dexscreener.com/token-profiles/latest/v1"));
      const profiles = (Array.isArray(payload) ? payload : [])
        .map(normalizeProfile)
        .filter((profile): profile is ProfileHit => Boolean(profile));
      profileCache.set("latest", profiles);
      dexState = "ok";
      return profiles;
    } catch {
      dexState = "error";
      return [];
    }
  }

  async function pumpCoins(term?: string): Promise<TokenSnapshot[]> {
    if (Date.now() < pumpOpenUntil) return [];
    const cached = pumpCache && Date.now() - pumpCache.at < 75_000 ? pumpCache.coins : undefined;
    let coins = cached;
    if (!coins) {
      try {
        const payload = await slowGate(() =>
          fetchPublicJson(
            fetchImpl,
            "https://frontend-api-v3.pump.fun/coins?offset=0&limit=40&sort=created_timestamp&order=DESC&includeNsfw=false",
          ),
        );
        const list = Array.isArray(payload)
          ? payload
          : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown[] }).data)
            ? (payload as { data: unknown[] }).data
            : [];
        coins = pickBestPairs(list.map(normalizePumpCoin).filter((coin): coin is TokenSnapshot => Boolean(coin)));
        pumpCache = { at: Date.now(), coins };
        pumpMessage = coins.length ? "pump.fun best-effort feed responded." : "pump.fun best-effort feed returned no coins.";
      } catch (error) {
        const status = httpStatus(error);
        if (status === 401 || status === 403 || status === 404 || status === 429 || status === 503) {
          pumpOpenUntil = Date.now() + 30 * 60_000;
        }
        pumpMessage = "pump.fun’s unofficial feed did not respond. New-pair matches are coming from DexScreener only.";
        return [];
      }
    }
    if (!term) return coins;
    return coins.filter((coin) => tokenMatchesTerm(coin, term));
  }

  return {
    search,
    tokens,
    latestProfiles,
    pumpCoins,
    status: () => ({ dexscreener: dexState, pump: pumpMessage }),
  };
}

export async function profilesForTerms(client: MarketClient, terms: string[]): Promise<TokenSnapshot[]> {
  const profiles = await client.latestProfiles();
  const matched = profiles.filter((profile) => {
    const blob = `${profile.description ?? ""} ${profile.links.map((link) => `${link.label ?? ""} ${link.url ?? ""}`).join(" ")}`.toLowerCase();
    return terms.some((term) => blob.includes(term.toLowerCase().replace(/^[@#$]/, "")));
  });
  const detailed = await client.tokens(matched.map((profile) => profile.mint));
  const byMint = new Map(matched.map((profile) => [profile.mint, profile]));
  return detailed.map((token) => mergeProfile(token, byMint.get(token.mint)));
}
