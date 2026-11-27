import { isValidSolanaAddress } from "../lib/addresses";
import { extensionForMime, isAllowedImageUrl, sniffImageMime, upgradeImageUrl } from "../lib/images";
import { pumpCreateUrl } from "../lib/terminals";
import { createMarketClient, profilesForTerms, type MarketClient } from "../lib/market";
import type { ExtensionRequest } from "../lib/messages";
import { aggregateNarrative, pruneEvents, type NarrativeEvent } from "../lib/narrative";
import { createGate, createTtlCache } from "../lib/net";
import { mergeProfile, pickBestPairs, tokenMatchesTerm, type TokenSnapshot } from "../lib/pairs";
import { scoreToken, type ScoredMatch } from "../lib/scoring";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { fetchSafety, type SafetyReport } from "../lib/solana";
import {
  getLocalState,
  getSettings,
  type CoinLogEntry,
  type KeywordHit,
  type NewPairRow,
} from "../lib/storage";
import { extractCandidates, searchTerms, type TweetPayload } from "../lib/terms";
import { unique } from "../lib/text";

const market: MarketClient = createMarketClient(fetch);
const safetyGate = createGate(800);
const safetyCache = createTtlCache<SafetyReport>(10 * 60_000, 80);
const analyzeCache = createTtlCache<ScoredMatch[]>(10 * 60_000, 120);
const inflight = new Map<string, Promise<ScoredMatch[]>>();
let analyzeActive = 0;
const analyzeWaiters: Array<() => void> = [];
let lastPoll = 0;

chrome.runtime.onInstalled.addListener(() => {
  void ensureSettings().then(() => reschedule());
});

chrome.runtime.onStartup.addListener(() => {
  void reschedule();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "poll-pairs") void pollPairs();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === "sync" || area === "local") && changes.settings) void reschedule();
});

chrome.runtime.onMessage.addListener((message: ExtensionRequest, _sender, sendResponse) => {
  void handle(message)
    .then(sendResponse)
    .catch((error: unknown) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : "Request failed" });
    });
  return true;
});

async function handle(message: ExtensionRequest): Promise<Record<string, unknown>> {
  switch (message.type) {
    case "ANALYZE_TWEET":
      return { ok: true, matches: await analyzeTweet(message.tweet) };
    case "LOOKUP_MINT":
      return lookupMint(message.mint);
    case "LOOKUP_SYMBOL":
      return lookupSymbol(message.symbol);
    case "SAFETY":
      return { ok: true, safety: await safetyFor(message.mint) };
    case "KEYWORD_HITS":
      await recordHits(message.hits, message.fresh);
      return { ok: true };
    case "NARRATIVE":
      await recordNarrative(message.events);
      return { ok: true };
    case "POLL_NOW":
      if (Date.now() - lastPoll < 20_000) return { ok: true, throttled: true };
      await pollPairs();
      return { ok: true };
    case "FETCH_IMAGE":
      return fetchImage(message.url);
    case "OPEN_TAB":
      if (message.url !== pumpCreateUrl()) return { ok: false, error: "Only the pump.fun create page can be opened." };
      await chrome.tabs.create({ url: message.url });
      return { ok: true };
    default:
      return { ok: false, error: "Unknown request" };
  }
}

async function ensureSettings(): Promise<void> {
  const current = await chrome.storage.local.get("settings");
  if (!current.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    try {
      await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
    } catch {
      // Sync is a copy. Local settings still work.
    }
  }
}

async function reschedule(): Promise<void> {
  const settings = await getSettings();
  const minutes = Math.max(1, settings.pollIntervalSec / 60);
  await chrome.alarms.clear("poll-pairs");
  chrome.alarms.create("poll-pairs", { periodInMinutes: minutes, delayInMinutes: 0.5 });
}

async function analyzeTweet(tweet: TweetPayload): Promise<ScoredMatch[]> {
  const settings = await getSettings();
  if (!settings.coinMatchEnabled) return [];
  const key = `${tweet.id}:${tweet.textHash}`;
  const cached = analyzeCache.get(key);
  if (cached) return cached;
  const existing = inflight.get(key);
  if (existing) return existing;
  const promise = withAnalyzeSlot(async () => {
    const again = analyzeCache.get(key);
    if (again) return again;
    const scored = await computeMatches(tweet, settings.minConfidence);
    analyzeCache.set(key, scored);
    await bumpStats(scored.length > 0);
    if (scored.length) await rememberCoins(tweet, scored);
    return scored;
  });
  inflight.set(key, promise);
  try {
    return await promise;
  } finally {
    inflight.delete(key);
  }
}

async function computeMatches(tweet: TweetPayload, minConfidence: number): Promise<ScoredMatch[]> {
  const candidates = extractCandidates(tweet);
  const terms = searchTerms(candidates);
  const collected: TokenSnapshot[] = [];
  if (tweet.addresses.length) collected.push(...(await market.tokens(tweet.addresses.slice(0, 3))));
  for (const term of terms) collected.push(...(await market.search(term.text)));
  if (terms[0]) collected.push(...(await market.pumpCoins(terms[0].text)));

  const profiles = await market.latestProfiles();
  const author = tweet.authorHandle.toLowerCase();
  const interesting = profiles
    .filter((profile) => {
      const blob = `${profile.description ?? ""} ${profile.links.map((link) => `${link.label ?? ""} ${link.url ?? ""}`).join(" ")}`.toLowerCase();
      if (author && blob.includes(author)) return true;
      return terms.some((term) => blob.includes(term.text.toLowerCase()));
    })
    .slice(0, 4);
  const detailed = await market.tokens(interesting.map((profile) => profile.mint));
  const profileMap = new Map(interesting.map((profile) => [profile.mint, profile]));
  collected.push(...detailed);

  const best = pickBestPairs(collected).map((token) => mergeProfile(token, profileMap.get(token.mint)));
  const scored = best
    .map((token) => scoreToken(token, tweet, candidates))
    .filter((match) => match.confidence >= minConfidence || tweet.addresses.includes(match.mint))
    .sort((a, b) => b.confidence - a.confidence);

  for (const address of tweet.addresses) {
    if (!isValidSolanaAddress(address)) continue;
    if (scored.some((match) => match.mint === address)) continue;
    scored.unshift(unresolvedAddress(address));
  }
  return scored.slice(0, 3);
}

function unresolvedAddress(mint: string): ScoredMatch {
  return {
    mint,
    name: "No pair yet",
    symbol: "—",
    socials: [],
    websites: [],
    source: "dexscreener",
    confidence: 60,
    reasons: ["contract address appears in the tweet", "no DexScreener pair yet"],
    listsAuthorAccount: false,
  };
}

async function lookupMint(mint: string): Promise<Record<string, unknown>> {
  if (!isValidSolanaAddress(mint)) return { ok: false, error: "That does not look like a Solana address." };
  const [token] = await market.tokens([mint]);
  const safety = await safetyFor(mint);
  if (!token) {
    return { ok: true, match: unresolvedAddress(mint), safety, status: market.status() };
  }
  const match = scoreToken(token, { authorHandle: "", url: "", addresses: [mint] }, []);
  return { ok: true, match, safety, status: market.status() };
}

async function lookupSymbol(symbol: string): Promise<Record<string, unknown>> {
  const pairs = await market.search(symbol.replace(/^\$/, ""));
  const match = pairs.find((pair) => pair.symbol.toLowerCase() === symbol.replace(/^\$/, "").toLowerCase()) ?? pairs[0];
  if (!match) return { ok: true, match: null, status: market.status() };
  return { ok: true, match, safety: await safetyFor(match.mint), status: market.status() };
}

async function safetyFor(mint: string): Promise<SafetyReport> {
  const cached = safetyCache.get(mint);
  if (cached) return cached;
  const settings = await getSettings();
  const report = await safetyGate(() => fetchSafety(fetch, settings.rpcUrl, mint));
  safetyCache.set(mint, report);
  return report;
}

async function recordHits(hits: KeywordHit[], fresh: boolean): Promise<void> {
  if (!hits.length) return;
  const state = await getLocalState();
  const settings = await getSettings();
  const seen = new Set(state.keywordLog.map((hit) => `${hit.tweetId}:${hit.keywordId}`));
  const added = hits.filter((hit) => {
    const key = `${hit.tweetId}:${hit.keywordId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!added.length) return;
  await chrome.storage.local.set({ keywordLog: [...added, ...state.keywordLog].slice(0, 100) });
  if (fresh && settings.notifications) {
    for (const hit of added.slice(0, 2)) notify(hit);
  }
}

function notify(hit: KeywordHit): void {
  try {
    chrome.notifications.create(`kw-${hit.id}`, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title: `Keyword · ${hit.keyword}`,
      message: `@${hit.author || "someone"}: ${hit.snippet}`,
    });
  } catch {
    // Notifications can be blocked in the browser. The popup log still records the hit.
  }
}

async function recordNarrative(events: NarrativeEvent[]): Promise<void> {
  if (!events.length) return;
  const state = await getLocalState();
  const narrative = pruneEvents([...state.narrative, ...events], Date.now());
  await chrome.storage.local.set({ narrative });
}

async function rememberCoins(tweet: TweetPayload, matches: ScoredMatch[]): Promise<void> {
  const state = await getLocalState();
  const entry: CoinLogEntry = {
    tweetId: tweet.id,
    url: tweet.url,
    author: tweet.authorHandle,
    authorName: tweet.authorName,
    snippet: tweet.text.replace(/\s+/g, " ").trim().slice(0, 160),
    at: Date.now(),
    matches,
  };
  const coinLog = [entry, ...state.coinLog.filter((row) => row.tweetId !== tweet.id)].slice(0, 40);
  await chrome.storage.local.set({ coinLog });
}

async function bumpStats(matched: boolean): Promise<void> {
  const state = await getLocalState();
  await chrome.storage.local.set({
    stats: {
      scanned: state.stats.scanned + 1,
      matched: state.stats.matched + (matched ? 1 : 0),
    },
  });
}

async function pollPairs(): Promise<void> {
  lastPoll = Date.now();
  const settings = await getSettings();
  const state = await getLocalState();
  const narrative = aggregateNarrative(state.narrative, settings.narrativeWindowHours, Date.now());
  const terms = unique([
    ...settings.keywords.filter((keyword) => keyword.enabled && !keyword.isRegex).map((keyword) => keyword.pattern),
    ...narrative.filter((row) => row.rising || row.count >= 3).slice(0, 5).map((row) => row.term),
  ])
    .map((term) => term.trim())
    .filter((term) => term.length >= 2)
    .slice(0, 6);

  const collected: TokenSnapshot[] = [];
  for (const term of terms) collected.push(...(await market.search(term)));
  collected.push(...(await market.pumpCoins()));
  try {
    collected.push(...(await profilesForTerms(market, terms)));
  } catch {
    // Profile enrichment is optional.
  }

  const freshAfter = Date.now() - 48 * 3_600_000;
  const counts = new Map(narrative.map((row) => [row.term.toLowerCase(), row]));
  const rows: NewPairRow[] = [];
  for (const token of pickBestPairs(collected)) {
    if (token.pairCreatedAt && token.pairCreatedAt < freshAfter) continue;
    const triggers = terms
      .filter((term) => tokenMatchesTerm(token, term))
      .map((term) => {
        const row = counts.get(term.toLowerCase());
        return { term, mentionCount: row?.count ?? 0, sampleUrls: row?.sampleUrls ?? [] };
      });
    if (!triggers.length) continue;
    const scored = scoreToken(
      token,
      { authorHandle: "", url: "", addresses: [] },
      triggers.map((trigger) => ({ text: trigger.term, kind: "word" as const, weight: 5 })),
    );
    rows.push({ token: scored, triggers, updatedAt: Date.now() });
  }
  rows.sort((a, b) => (b.token.pairCreatedAt ?? 0) - (a.token.pairCreatedAt ?? 0));
  const top = rows.slice(0, 12);
  for (const row of top.slice(0, 5)) {
    row.safety = await safetyFor(row.token.mint);
  }
  await chrome.storage.local.set({ newPairs: top, pumpStatus: market.status() });
}

async function fetchImage(url: string): Promise<Record<string, unknown>> {
  const upgraded = upgradeImageUrl(url);
  if (!isAllowedImageUrl(upgraded)) return { ok: false, error: "That image host is not fetched." };
  try {
    const response = await fetch(upgraded, {
      credentials: "omit",
      referrer: "https://x.com/",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { ok: false, error: "Could not download the image." };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 4_000_000) return { ok: false, error: "Image is too large to attach." };
    const mime = sniffImageMime(bytes, response.headers.get("content-type") || "");
    return { ok: true, base64: bytesToBase64(bytes), mime, filename: `tweet-image.${extensionForMime(mime)}` };
  } catch {
    return { ok: false, error: "Could not download the image." };
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function withAnalyzeSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      analyzeActive += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          analyzeActive -= 1;
          analyzeWaiters.shift()?.();
        });
    };
    if (analyzeActive >= 2) analyzeWaiters.push(start);
    else start();
  });
}

