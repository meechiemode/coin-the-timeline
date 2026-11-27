import { describe, expect, it } from "vitest";
import { extractAddresses, extractCashtags, isValidSolanaAddress } from "../src/lib/addresses";
import { upgradeImageUrl } from "../src/lib/images";
import { findKeywordRanges } from "../src/lib/keywords";
import { cleanName, cleanTicker, isForbiddenControl, isSocialDisclosure, suggestLaunch } from "../src/lib/launch";
import { aggregateNarrative } from "../src/lib/narrative";
import { assertDataUrl, fetchPublicJson } from "../src/lib/net";
import { normalizeDexPair, normalizePumpCoin, tokenMatchesTerm } from "../src/lib/pairs";
import { scoreToken } from "../src/lib/scoring";
import { safetyLines } from "../src/lib/solana";
import { extractCandidates } from "../src/lib/terms";
import { birdeyeUrl, pumpCreateUrl, solscanUrl, terminalUrl } from "../src/lib/terminals";
import type { TokenSnapshot } from "../src/lib/pairs";

const WSOL = "So11111111111111111111111111111111111111112";
const PUMP = "4nBQGUjd3oRSEQCkbRuBVsz1QA2XuJuXJwPWvG5Cpump";

describe("addresses", () => {
  it("accepts a 32-byte Solana address and a pump.fun mint", () => {
    expect(isValidSolanaAddress(WSOL)).toBe(true);
    expect(isValidSolanaAddress(PUMP)).toBe(true);
    expect(isValidSolanaAddress("0OIlnotbase58")).toBe(false);
    expect(isValidSolanaAddress("short")).toBe(false);
  });

  it("extracts addresses and cashtags without swallowing neighbors", () => {
    const text = `before ${PUMP} after $IceCream and $SOL.`;
    expect(extractAddresses(text)).toEqual([PUMP]);
    expect(extractCashtags(text)).toEqual(["IceCream", "SOL"]);
  });
});

describe("terms", () => {
  it("keeps distinctive phrases and drops stopwords", () => {
    const candidates = extractCandidates({
      text: 'the new meme "ice cream cat" just launched $ICECREAM #IceCreamCat',
      authorHandle: "icequeen",
      authorName: "Ice Queen",
      imageAlt: ["a cat on a skateboard"],
      quotedText: "quoted skateboard",
      domains: ["example.com"],
      mentions: ["someone"],
      cashtags: ["ICECREAM"],
      addresses: [],
    });
    const texts = candidates.map((candidate) => candidate.text.toLowerCase());
    expect(texts).toContain("icecream");
    expect(texts).toContain("ice cream cat");
    expect(texts.some((text) => text.includes("icecreamcat"))).toBe(true);
    expect(texts).not.toContain("the");
    expect(texts).not.toContain("just");
    expect(texts).toContain("skateboard");
  });
});

describe("scoring", () => {
  const base: TokenSnapshot = {
    mint: PUMP,
    name: "Ice Cream Cat",
    symbol: "ICECREAM",
    socials: [],
    websites: [],
    source: "dexscreener",
    pairCreatedAt: 1_700_000_000_000,
  };

  it("explains a name match and a launch a few minutes after the tweet", () => {
    const tweetedAt = base.pairCreatedAt! - 4 * 60_000;
    const scored = scoreToken(base, { authorHandle: "alice", url: "https://x.com/alice/status/1234567890123456789", tweetedAt, addresses: [] }, [
      { text: "Ice Cream Cat", kind: "phrase", weight: 9 },
    ]);
    expect(scored.reasons).toContain('name matches "Ice Cream Cat"');
    expect(scored.reasons.some((reason) => reason.includes("launched") && reason.includes("4 min"))).toBe(true);
    expect(scored.confidence).toBeGreaterThanOrEqual(40);
    expect(scored.listsAuthorAccount).toBe(false);
    expect(JSON.stringify(scored).toLowerCase()).not.toMatch(/unruggable|\bsafe\b|official coin/);
  });

  it("says when a token lists the author account and does not call that official by itself", () => {
    const scored = scoreToken(
      { ...base, socials: [{ platform: "twitter", handle: "https://x.com/alice" }] },
      { authorHandle: "Alice", url: "https://x.com/alice/status/1", addresses: [] },
      [],
    );
    expect(scored.listsAuthorAccount).toBe(true);
    expect(scored.reasons).toContain("token links this X account (@alice)");
    expect(scored.reasons.join(" ").toLowerCase()).not.toContain("official");
  });
});

describe("keywords", () => {
  it("respects whole words and case", () => {
    expect(findKeywordRanges("a category cat", "cat", { caseSensitive: false, wholeWord: true, isRegex: false })).toEqual([[11, 14]]);
    expect(findKeywordRanges("Cat cat", "Cat", { caseSensitive: true, wholeWord: true, isRegex: false })).toEqual([[0, 3]]);
    expect(findKeywordRanges("black cat", "c.t", { caseSensitive: false, wholeWord: false, isRegex: true })).toEqual([[6, 9]]);
  });
});

describe("terminals", () => {
  it("builds public deep links with the mint and no referral", () => {
    const target = { mint: PUMP, pairAddress: WSOL, dexId: "pumpfun", source: "pumpfun" };
    expect(terminalUrl("axiom", target)).toBe(`https://axiom.trade/t/${PUMP}`);
    expect(terminalUrl("padre", target)).toBe(`https://trade.padre.gg/trade/solana/${PUMP}`);
    expect(terminalUrl("photon", target)).toBe(`https://photon-sol.tinyastro.io/en/lp/${PUMP}`);
    expect(terminalUrl("bullx", target)).toBe(`https://neo.bullx.io/terminal?chainId=1399811149&address=${PUMP}`);
    expect(terminalUrl("pumpfun", target)).toBe(`https://pump.fun/coin/${PUMP}`);
    expect(terminalUrl("dexscreener", target)).toBe(`https://dexscreener.com/solana/${WSOL}`);
    expect(pumpCreateUrl()).toBe("https://pump.fun/create");
    expect(solscanUrl(PUMP)).toContain(PUMP);
    expect(birdeyeUrl(PUMP)).toContain("chain=solana");
    for (const id of ["axiom", "padre", "photon", "bullx", "pumpfun", "dexscreener"] as const) {
      expect(terminalUrl(id, target)).not.toMatch(/rk=|@memescope|ref=/);
    }
    expect(terminalUrl("pumpfun", { mint: WSOL })).toBeNull();
  });
});

describe("launch draft", () => {
  it("keeps name, ticker, and description inside pump.fun limits", () => {
    const suggestion = suggestLaunch({
      text: "x".repeat(2500),
      authorName: "Ice Queen",
      candidates: [{ text: "Ice Cream Cat", kind: "phrase", weight: 9 }, { text: "ICECREAM", kind: "cashtag", weight: 10 }],
    });
    expect([...suggestion.name].length).toBeLessThanOrEqual(31);
    expect(suggestion.ticker).toBe("ICECREAM");
    expect(suggestion.ticker.length).toBeLessThanOrEqual(10);
    expect(suggestion.description.length).toBeLessThanOrEqual(1999);
    expect(cleanTicker("Skateboard Day")).toBe("SD");
    expect(cleanName("a".repeat(80)).length).toBe(31);
  });

  it("will not treat the create button as a social disclosure", () => {
    expect(isSocialDisclosure("Add social links (Optional)")).toBe(true);
    expect(isForbiddenControl("Create coin")).toBe(true);
    expect(isSocialDisclosure("Create coin")).toBe(false);
  });
});

describe("narrative", () => {
  it("marks a word as rising when it shows up in a burst", () => {
    const now = 10_000_000;
    const events = Array.from({ length: 4 }, (_, index) => ({
      term: "skateboard",
      kind: "word" as const,
      at: now - index * 60_000,
      tweetId: String(index),
      author: "a",
      url: "https://x.com/a/status/1",
    }));
    const [row] = aggregateNarrative(events, 6, now);
    expect(row?.count).toBe(4);
    expect(row?.rising).toBe(true);
  });
});

describe("market data boundaries", () => {
  it("refuses trading terminals as data sources", async () => {
    expect(() => assertDataUrl("https://axiom.trade/t/abc")).toThrow(/not a public data source/);
    expect(() => assertDataUrl("https://trade.padre.gg/trade/solana/abc")).toThrow(/not a public data source/);
    await expect(fetchPublicJson(fetch, "https://axiom.trade/pulse")).rejects.toThrow(/not a public data source/);
  });

  it("normalizes a DexScreener pair and ignores wrapped SOL as the base", () => {
    const pair = normalizeDexPair({
      chainId: "solana",
      dexId: "raydium",
      pairAddress: "pair",
      baseToken: { address: PUMP, name: "Cat", symbol: "CAT" },
      priceUsd: "0.01",
      priceChange: { h24: 12.5 },
      volume: { h24: 1000 },
      liquidity: { usd: 500 },
      marketCap: 2000,
      fdv: 4000,
      txns: { h24: { buys: 8, sells: 3 } },
      pairCreatedAt: 10,
      info: { socials: [{ platform: "twitter", handle: "alice" }], websites: [{ url: "https://example.com" }] },
    });
    expect(pair?.symbol).toBe("CAT");
    expect(pair?.buys24h).toBe(8);
    expect(tokenMatchesTerm(pair!, "cat")).toBe(true);
    expect(normalizeDexPair({ chainId: "solana", baseToken: { address: WSOL, name: "SOL", symbol: "SOL" } })).toBeNull();
    const pump = normalizePumpCoin({
      mint: PUMP,
      name: "Inumas",
      symbol: "Inumas",
      created_timestamp: 1_795_782_577_000,
      twitter: "https://x.com/newpa1rs/status/2126292304629481688",
    });
    expect(pump?.pairCreatedAt).toBe(1_795_782_577_000);
    expect(pump?.socials[0]?.handle).toContain("x.com");
  });
});

describe("images and safety copy", () => {
  it("asks Twitter for a full-size profile image", () => {
    expect(upgradeImageUrl("https://pbs.twimg.com/profile_images/1/pic_normal.jpg")).toBe(
      "https://pbs.twimg.com/profile_images/1/pic.jpg",
    );
    expect(upgradeImageUrl("https://pbs.twimg.com/media/abc?format=jpg&name=small")).toContain("name=large");
  });

  it("keeps on-chain wording neutral", () => {
    const lines = safetyLines({
      ok: true,
      mintAuthority: "none",
      freezeAuthority: "present",
      top10Pct: 22.5,
      lines: [],
    });
    expect(lines.join(" ")).toContain("Mint authority: none");
    expect(lines.join(" ")).toContain("Freeze authority: set");
    expect(lines.join(" ").toLowerCase()).not.toMatch(/unruggable|\bsafe\b/);
  });
});
