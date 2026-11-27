import { collapseWhitespace } from "./text";

export const PUMP_NAME_MAX = 31;
export const PUMP_TICKER_MAX = 10;
export const PUMP_DESCRIPTION_MAX = 1999;

export interface LaunchCandidate {
  text: string;
  kind: string;
  weight: number;
}

export interface LaunchSuggestion {
  name: string;
  ticker: string;
  description: string;
}

export function cleanName(source: string): string {
  const name = collapseWhitespace(source.replace(/[#$]/g, ""));
  const cut = [...name].slice(0, PUMP_NAME_MAX).join("").trim();
  return cut || "Untitled";
}

export function cleanTicker(source: string): string {
  const words = source
    .replace(/\$/g, "")
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean);
  let raw = "";
  if (words.length >= 2 && words.length <= 5) {
    raw = words.map((word) => word[0] ?? "").join("");
  }
  if (raw.length < 2) raw = words.join("");
  raw = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.length < 2) raw = "COIN";
  return raw.slice(0, PUMP_TICKER_MAX);
}

export function suggestLaunch(input: {
  text: string;
  authorName: string;
  candidates: LaunchCandidate[];
}): LaunchSuggestion {
  const ranked = [...input.candidates].sort((a, b) => b.weight - a.weight);
  const cashtag = ranked.find((candidate) => candidate.kind === "cashtag");
  const named = ranked.find((candidate) =>
    ["phrase", "hashtag", "word", "name", "alt", "quote"].includes(candidate.kind),
  );
  const nameSource = named?.text || cashtag?.text || input.authorName || input.text;
  const name = cleanName(nameSource);
  const ticker = cleanTicker(cashtag?.text || name);
  const description = collapseWhitespace(input.text).slice(0, PUMP_DESCRIPTION_MAX);
  return { name, ticker, description };
}

export interface LaunchDraft {
  tweetUrl: string;
  name: string;
  ticker: string;
  description: string;
  imageUrl?: string;
  authorHandle?: string;
  createdAt: number;
  applied?: boolean;
}

export function isForbiddenControl(label: string): boolean {
  return /create coin|create\b|buy\b|sign\b|connect|wallet|mayhem|submit|private key|seed phrase/i.test(label);
}

export function isSocialDisclosure(label: string): boolean {
  return /add social links/i.test(label) && !isForbiddenControl(label.replace(/add social links/i, ""));
}
