import { normalizeSettings, type Settings } from "./settings";
import type { NarrativeEvent } from "./narrative";
import type { ScoredMatch } from "./scoring";
import type { LaunchDraft } from "./launch";
import type { SafetyReport } from "./solana";
import type { MarketStatus } from "./market";

export interface KeywordHit {
  id: string;
  keyword: string;
  keywordId: string;
  author: string;
  snippet: string;
  url: string;
  time: number;
  tweetId: string;
}

export interface CoinLogEntry {
  tweetId: string;
  url: string;
  author: string;
  authorName: string;
  snippet: string;
  at: number;
  matches: ScoredMatch[];
}

export interface NewPairTrigger {
  term: string;
  mentionCount: number;
  sampleUrls: string[];
}

export interface NewPairRow {
  token: ScoredMatch;
  triggers: NewPairTrigger[];
  safety?: SafetyReport;
  updatedAt: number;
}

export interface LocalState {
  keywordLog: KeywordHit[];
  coinLog: CoinLogEntry[];
  newPairs: NewPairRow[];
  narrative: NarrativeEvent[];
  pumpStatus: MarketStatus;
  stats: { scanned: number; matched: number };
}

const EMPTY_LOCAL: LocalState = {
  keywordLog: [],
  coinLog: [],
  newPairs: [],
  narrative: [],
  pumpStatus: { dexscreener: "ok", pump: "pump.fun feed has not been requested yet." },
  stats: { scanned: 0, matched: 0 },
};

export async function getSettings(): Promise<Settings> {
  const local = await chrome.storage.local.get("settings");
  if (local.settings) return normalizeSettings(local.settings);
  const sync = await chrome.storage.sync.get("settings");
  if (sync.settings) {
    await chrome.storage.local.set({ settings: sync.settings });
    return normalizeSettings(sync.settings);
  }
  return normalizeSettings(null);
}

export async function setSettings(settings: Settings): Promise<void> {
  const normalized = normalizeSettings(settings);
  await chrome.storage.local.set({ settings: normalized });
  try {
    await chrome.storage.sync.set({ settings: normalized });
  } catch {
    // Sync can reject a large keyword list. The local copy still applies on this browser.
  }
}

export async function getLocalState(): Promise<LocalState> {
  const stored = await chrome.storage.local.get(["keywordLog", "coinLog", "newPairs", "narrative", "pumpStatus", "stats"]);
  return {
    keywordLog: Array.isArray(stored.keywordLog) ? stored.keywordLog : EMPTY_LOCAL.keywordLog,
    coinLog: Array.isArray(stored.coinLog) ? stored.coinLog : EMPTY_LOCAL.coinLog,
    newPairs: Array.isArray(stored.newPairs) ? stored.newPairs : EMPTY_LOCAL.newPairs,
    narrative: Array.isArray(stored.narrative) ? stored.narrative : EMPTY_LOCAL.narrative,
    pumpStatus: stored.pumpStatus ?? EMPTY_LOCAL.pumpStatus,
    stats: stored.stats ?? EMPTY_LOCAL.stats,
  };
}

export async function getLaunchDraft(): Promise<LaunchDraft | null> {
  const stored = await chrome.storage.local.get("launchDraft");
  const draft = stored.launchDraft as LaunchDraft | undefined;
  if (!draft || typeof draft.tweetUrl !== "string") return null;
  if (Date.now() - draft.createdAt > 10 * 60_000) return null;
  return draft;
}

export async function setLaunchDraft(draft: LaunchDraft): Promise<void> {
  await chrome.storage.local.set({ launchDraft: draft });
}
