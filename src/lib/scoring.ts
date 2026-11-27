import { clamp, normalizeHandle, statusId } from "./text";
import type { Candidate, TweetPayload } from "./terms";
import type { TokenSnapshot } from "./pairs";

export interface ScoredMatch extends TokenSnapshot {
  confidence: number;
  reasons: string[];
  listsAuthorAccount: boolean;
}

const QUOTE_SYMBOLS = new Set(["SOL", "WSOL", "USDC", "USDT", "USD", "BTC", "ETH", "BNB"]);
const GENERIC_SYMBOLS = new Set(["AI", "THE", "MEME", "COIN", "PUMP", "MOON", "GM", "NFT", "CAT", "DOG"]);

export function scoreToken(token: TokenSnapshot, tweet: Pick<TweetPayload, "authorHandle" | "url" | "tweetedAt" | "addresses">, candidates: Candidate[]): ScoredMatch {
  const reasons: string[] = [];
  let points = 0;
  let exactName = false;
  let listsAuthorAccount = false;

  if (tweet.addresses.some((address) => address === token.mint)) {
    points += 70;
    reasons.push("contract address appears in the tweet");
  }

  const author = normalizeHandle(tweet.authorHandle);
  const socialHit = token.socials.some((social) => normalizeHandle(social.handle) === author && author.length > 1);
  const websiteHit = token.websites.some((site) => normalizeHandle(site) === author && author.length > 1);
  if (author && (socialHit || websiteHit)) {
    points += 50;
    listsAuthorAccount = true;
    reasons.push(`token links this X account (@${author})`);
  }

  const tweetStatus = statusId(tweet.url);
  const blob = `${token.description ?? ""} ${token.websites.join(" ")} ${token.socials.map((social) => social.handle).join(" ")}`;
  if (tweetStatus && blob.includes(tweetStatus)) {
    points += 58;
    reasons.push("token links this tweet");
  }

  const name = normalizeLabel(token.name);
  const symbol = token.symbol.trim();
  const symbolUpper = symbol.toUpperCase();

  let namePoints = 0;
  let nameReason = "";
  let symbolPoints = 0;
  let symbolReason = "";
  let descriptionPoints = 0;
  let descriptionReason = "";

  for (const candidate of candidates) {
    if (candidate.kind === "ca") continue;
    const label = normalizeLabel(candidate.text);
    if (!label || isTiny(label)) continue;
    if (name && name === label && namePoints < 46) {
      namePoints = 46;
      exactName = true;
      nameReason = `name matches "${candidate.text}"`;
    } else if (name && wholeContains(name, label) && namePoints < 24) {
      namePoints = 24;
      nameReason = `name matches "${candidate.text}"`;
    }
    if (symbolUpper && symbolUpper === candidate.text.toUpperCase() && !QUOTE_SYMBOLS.has(symbolUpper)) {
      let award = 44;
      if (GENERIC_SYMBOLS.has(symbolUpper) && candidate.kind !== "cashtag") award = 16;
      if (symbolUpper.length <= 2 && candidate.kind !== "cashtag") award = 0;
      if (award > symbolPoints) {
        symbolPoints = award;
        symbolReason = `symbol matches "${candidate.text}"`;
      }
    }
    if (token.description && wholeContains(normalizeLabel(token.description), label) && label.length >= 4 && descriptionPoints < 14) {
      descriptionPoints = 14;
      descriptionReason = `description matches "${candidate.text}"`;
    }
  }

  if (namePoints) {
    points += namePoints;
    reasons.push(nameReason);
  }
  if (symbolPoints) {
    points += symbolPoints;
    reasons.push(symbolReason);
  }
  if (descriptionPoints) {
    points += descriptionPoints;
    reasons.push(descriptionReason);
  }

  if (tweet.tweetedAt && token.pairCreatedAt) {
    const delta = token.pairCreatedAt - tweet.tweetedAt;
    const timing = timingScore(delta);
    if (timing) {
      points += timing.points;
      reasons.push(timing.reason);
    }
  }

  if (token.mint.toLowerCase().endsWith("pump") && (exactName || symbolPoints >= 44)) {
    points += 4;
    reasons.push("pump.fun-style mint");
  }

  if (!listsAuthorAccount && !exactName && symbolPoints > 0 && GENERIC_SYMBOLS.has(symbolUpper)) {
    points -= 30;
  }

  return {
    ...token,
    confidence: clamp(Math.round(points), 0, 99),
    reasons: reasons.filter(Boolean).slice(0, 5),
    listsAuthorAccount,
  };
}

function timingScore(deltaMs: number): { points: number; reason: string } | null {
  const minutes = Math.round(deltaMs / 60_000);
  if (minutes >= 0 && minutes <= 30) return { points: 28, reason: `launched ${Math.max(minutes, 1)} min after tweet` };
  if (minutes > 30 && minutes <= 120) return { points: 18, reason: `launched ${Math.round(minutes / 60)} hr after tweet` };
  if (minutes > 120 && minutes <= 12 * 60) return { points: 10, reason: `launched ${Math.round(minutes / 60)} hr after tweet` };
  if (minutes < 0 && minutes >= -360) return { points: 8, reason: "pair was created shortly before this tweet" };
  return null;
}

function normalizeLabel(value: string): string {
  return value.toLowerCase().replace(/[@#$]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function wholeContains(haystack: string, needle: string): boolean {
  if (!needle || needle.length < 3) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^| )${escaped}( |$)`, "i").test(haystack);
}

function isTiny(value: string): boolean {
  return value.replace(/\s/g, "").length < 2;
}

export function chipLabel(matches: Array<Pick<ScoredMatch, "reasons">>): string {
  const inText = matches.filter((match) => match.reasons.some((reason) => reason.startsWith("contract address"))).length;
  const possible = matches.length - inText;
  if (possible === 0 && inText > 0) return inText === 1 ? "1 coin in text" : `${inText} coins in text`;
  if (inText === 0) return matches.length === 1 ? "1 possible coin" : `${matches.length} possible coins`;
  return `${matches.length} coins`;
}
