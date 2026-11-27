import { findAddressRanges, findCashtagRanges } from "../../lib/addresses";
import { findKeywordRanges } from "../../lib/keywords";
import { suggestLaunch } from "../../lib/launch";
import { pumpCreateUrl } from "../../lib/terminals";
import { chipLabel, type ScoredMatch } from "../../lib/scoring";
import { getSettings, setLaunchDraft, type KeywordHit } from "../../lib/storage";
import { normalizeSettings, type Settings } from "../../lib/settings";
import { extractCandidates, type TweetPayload } from "../../lib/terms";
import { hexToRgba, safeColor } from "../../lib/text";
import { parseArticle, tweetTextRoots } from "./parse";
import { createCardHost, positionCard, renderTokenCard, type CardToken } from "./panel";

interface Hit {
  node: Text;
  start: number;
  end: number;
  kind: "ca" | "cashtag";
  value: string;
}

interface ArticleState {
  hash: string;
  gen: number;
  hits: Hit[];
  ranges: Map<string, Range[]>;
  payload: TweetPayload;
  keywords: Array<{ id: string; pattern: string }>;
  reported: boolean;
  coins?: ScoredMatch[];
  coinsFor?: string;
}

const states = new WeakMap<HTMLElement, ArticleState>();
const hover = createCardHost();
const listCard = createCardHost();
let settings: Settings = normalizeSettings(null);
let generation = 1;
let armed = false;
let armScheduled = false;
let scanTimer = 0;
let hoverTimer = 0;
let hideTimer = 0;
let hoverToken = 0;
let listArticle: HTMLElement | null = null;

void init();

async function init(): Promise<void> {
  settings = await getSettings();
  injectHighlightStyle();
  document.documentElement.append(hover.host, listCard.host);
  hover.host.hidden = true;
  listCard.host.hidden = true;
  hover.host.addEventListener("mouseenter", () => window.clearTimeout(hideTimer));
  listCard.host.addEventListener("mouseenter", () => window.clearTimeout(hideTimer));
  const observer = new MutationObserver((mutations) => {
    if (mutations.every((mutation) => isOurMutation(mutation))) return;
    scheduleScan();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("mousemove", onMouseMove, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideCards();
  });
  document.addEventListener("scroll", () => hideCards(), true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === "sync" || area === "local") && changes.settings) {
      settings = normalizeSettings(changes.settings.newValue);
      generation += 1;
      injectHighlightStyle();
      scheduleScan();
    }
  });
  scheduleScan();
}

function scheduleScan(): void {
  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(scan, 220);
}

function scan(): void {
  const articles = [...document.querySelectorAll('article[data-testid="tweet"]')] as HTMLElement[];
  const usedNames = new Set<string>();
  const buckets = new Map<string, Range[]>();
  const freshHits: KeywordHit[] = [];
  const narrative: Array<{ term: string; kind: "word" | "cashtag" | "ca"; at: number; tweetId: string; author: string; url: string }> = [];

  for (const article of articles) {
    const payload = parseArticle(article);
    if (!payload) continue;
    let state = states.get(article);
    if (!state || state.hash !== payload.textHash || state.gen !== generation) {
      state = buildState(article, payload);
      states.set(article, state);
    }
    for (const [name, ranges] of state.ranges) {
      usedNames.add(name);
      const bucket = buckets.get(name) ?? [];
      bucket.push(...ranges);
      buckets.set(name, bucket);
    }
    paintOverlay(article, state);
    applyFilter(article, state);
    if (!state.reported) {
      state.reported = true;
      freshHits.push(...keywordHits(state));
      narrative.push(...narrativeEvents(state.payload));
    }
    watchVisibility(article);
  }
  applyHighlights(buckets, usedNames);
  if (!armed && !armScheduled && articles.length) {
    armScheduled = true;
    window.setTimeout(() => {
      armed = true;
    }, 3000);
  }
  if (freshHits.length) {
    void chrome.runtime.sendMessage({ type: "KEYWORD_HITS", hits: freshHits, fresh: armed });
  }
  if (narrative.length) void chrome.runtime.sendMessage({ type: "NARRATIVE", events: narrative });
}

function buildState(article: HTMLElement, payload: TweetPayload): ArticleState {
  const ranges = new Map<string, Range[]>();
  const hits: Hit[] = [];
  const keywords: Array<{ id: string; pattern: string }> = [];
  const enabled = settings.keywords.filter((keyword) => keyword.enabled);
  for (const root of tweetTextRoots(article)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode() as Text | null;
    while (node) {
      const value = node.nodeValue || "";
      if (settings.highlightEnabled) {
        for (const keyword of enabled) {
          const found = findKeywordRanges(value, keyword.pattern, {
            caseSensitive: settings.caseSensitive,
            wholeWord: settings.wholeWord,
            isRegex: keyword.isRegex,
          });
          if (!found.length) continue;
          const name = highlightName(keyword.id);
          const list = ranges.get(name) ?? [];
          for (const [start, end] of found) list.push(rangeOf(node, start, end));
          ranges.set(name, list);
          if (!keywords.some((item) => item.id === keyword.id)) keywords.push({ id: keyword.id, pattern: keyword.pattern });
        }
      } else {
        for (const keyword of enabled) {
          if (findKeywordRanges(value, keyword.pattern, {
            caseSensitive: settings.caseSensitive,
            wholeWord: settings.wholeWord,
            isRegex: keyword.isRegex,
          }).length && !keywords.some((item) => item.id === keyword.id)) {
            keywords.push({ id: keyword.id, pattern: keyword.pattern });
          }
        }
      }
      if (settings.caHoverEnabled) {
        for (const found of findAddressRanges(value)) {
          hits.push({ node, start: found.start, end: found.end, kind: "ca", value: found.value });
          pushRange(ranges, "tc-ca", rangeOf(node, found.start, found.end));
        }
      }
      if (settings.cashtagEnabled) {
        for (const found of findCashtagRanges(value)) {
          hits.push({ node, start: found.start, end: found.end, kind: "cashtag", value: found.value });
          pushRange(ranges, "tc-tag", rangeOf(node, found.start, found.end));
        }
      }
      node = walker.nextNode() as Text | null;
    }
  }
  const previous = states.get(article);
  return {
    hash: payload.textHash,
    gen: generation,
    hits,
    ranges,
    payload,
    keywords,
    reported: previous?.hash === payload.textHash ? previous.reported : false,
    coins: previous?.hash === payload.textHash ? previous.coins : undefined,
    coinsFor: previous?.hash === payload.textHash ? previous.coinsFor : undefined,
  };
}

function paintOverlay(article: HTMLElement, state: ArticleState): void {
  if (getComputedStyle(article).position === "static") article.style.position = "relative";
  let overlay = article.querySelector(":scope > .tc-overlay") as HTMLElement | null;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "tc-overlay";
    article.append(overlay);
  }
  overlay.replaceChildren();
  if (state.keywords.length) {
    const badge = pill(state.keywords.length === 1 ? state.keywords[0].pattern : `${state.keywords.length} keywords`, "keyword");
    badge.disabled = true;
    overlay.append(badge);
  }
  if (settings.coinMatchEnabled) {
    const chip = pill(state.coins?.length ? chipLabel(state.coins) : "Checking coins…", "coin");
    chip.hidden = !state.coins?.length;
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleList(article, state, chip);
    });
    overlay.append(chip);
    if (!state.coins && state.coinsFor !== state.hash && article.dataset.tcVisible === "1") requestCoins(article, chip);
  }
  if (settings.launchButtonEnabled && state.payload.url) {
    const launch = pill("Launch coin", "launch");
    launch.title = "Open pump.fun’s create page with a draft from this tweet. Nothing is submitted.";
    launch.addEventListener("click", (event) => {
      event.stopPropagation();
      void launchFrom(state.payload);
    });
    overlay.append(launch);
  }
}

function applyFilter(article: HTMLElement, state: ArticleState): void {
  article.classList.remove("tc-dim", "tc-hide");
  const active = settings.keywords.some((keyword) => keyword.enabled);
  if (!active || settings.filterMode === "off") return;
  if (state.keywords.length) return;
  article.classList.add(settings.filterMode === "hide" ? "tc-hide" : "tc-dim");
}

function watchVisibility(article: HTMLElement): void {
  if (article.dataset.tcWatch === "1") return;
  article.dataset.tcWatch = "1";
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        article.dataset.tcVisible = entry.isIntersecting ? "1" : "0";
        if (!entry.isIntersecting || !settings.coinMatchEnabled) continue;
        const state = states.get(article);
        const chip = article.querySelector('.tc-pill[data-kind="coin"]') as HTMLButtonElement | null;
        if (state && chip && !state.coins && state.coinsFor !== state.hash) requestCoins(article, chip);
      }
    },
    { rootMargin: "180px" },
  );
  observer.observe(article);
}

const pending = new WeakMap<HTMLElement, number>();

function requestCoins(article: HTMLElement, chip: HTMLButtonElement): void {
  if (pending.has(article)) return;
  const timer = window.setTimeout(() => {
    pending.delete(article);
    if (article.dataset.tcVisible !== "1") return;
    const current = states.get(article);
    if (!current || current.coinsFor === current.hash) return;
    current.coinsFor = current.hash;
    void chrome.runtime.sendMessage({ type: "ANALYZE_TWEET", tweet: current.payload }).then((response) => {
      const matches = (response?.matches ?? []) as ScoredMatch[];
      current.coins = matches;
      if (!matches.length) {
        chip.hidden = true;
        return;
      }
      chip.hidden = false;
      chip.textContent = chipLabel(matches);
    });
  }, 650);
  pending.set(article, timer);
}

async function launchFrom(tweet: TweetPayload): Promise<void> {
  const suggestion = suggestLaunch({
    text: tweet.text,
    authorName: tweet.authorName,
    candidates: extractCandidates(tweet),
  });
  const imageUrl = tweet.imageUrl || tweet.avatarUrl;
  await setLaunchDraft({
    tweetUrl: tweet.url,
    name: suggestion.name,
    ticker: suggestion.ticker,
    description: suggestion.description,
    imageUrl,
    authorHandle: tweet.authorHandle,
    createdAt: Date.now(),
    applied: false,
  });
  await chrome.runtime.sendMessage({ type: "OPEN_TAB", url: pumpCreateUrl() });
}

function toggleList(article: HTMLElement, state: ArticleState, chip: HTMLElement): void {
  if (listArticle === article && !listCard.host.hidden) {
    listCard.host.hidden = true;
    listArticle = null;
    return;
  }
  listArticle = article;
  const rect = chip.getBoundingClientRect();
  positionCard(listCard.host, rect.left, rect.bottom);
  listCard.host.hidden = false;
  const body = listCard.body;
  body.replaceChildren();
  const matches = state.coins ?? [];
  if (!matches.length) {
    body.textContent = "No possible coins for this tweet yet.";
    return;
  }
  matches.forEach((match, index) => {
    const block = document.createElement("div");
    renderTokenCard(block, { heading: index === 0 ? chipLabel(matches) : "Also possible", token: match, settings, safety: null });
    body.append(block);
    void chrome.runtime.sendMessage({ type: "SAFETY", mint: match.mint }).then((response) => {
      if (listArticle !== article) return;
      renderTokenCard(block, { heading: index === 0 ? chipLabel(matches) : "Also possible", token: match, settings, safety: response?.safety });
    });
  });
}

function onMouseMove(event: MouseEvent): void {
  const target = event.target as Node | null;
  if (hover.host.contains(target) || listCard.host.contains(target)) return;
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => {
    const hit = hitTest(event.clientX, event.clientY);
    if (!hit) {
      scheduleHide();
      return;
    }
    window.clearTimeout(hideTimer);
    openHover(hit, event.clientX, event.clientY);
  }, 180);
}

function hitTest(x: number, y: number): Hit | null {
  const caret = caretAt(x, y);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE) return null;
  const article = (caret.node.parentElement?.closest('article[data-testid="tweet"]') as HTMLElement | null) ?? null;
  if (!article) return null;
  const state = states.get(article);
  if (!state) return null;
  return (
    state.hits.find((hit) => hit.node === caret.node && caret.offset >= hit.start && caret.offset < hit.end) ?? null
  );
}

function openHover(hit: Hit, x: number, y: number): void {
  const token = ++hoverToken;
  positionCard(hover.host, x, y);
  hover.host.hidden = false;
  renderTokenCard(hover.body, { heading: hit.kind === "ca" ? "Contract address" : `$${hit.value}`, settings, message: "Looking up…" });
  const message = hit.kind === "ca"
    ? { type: "LOOKUP_MINT", mint: hit.value }
    : { type: "LOOKUP_SYMBOL", symbol: hit.value };
  void chrome.runtime.sendMessage(message).then((response) => {
    if (token !== hoverToken || hover.host.hidden) return;
    const match = response?.match as CardToken | null;
    renderTokenCard(hover.body, {
      heading: hit.kind === "ca" ? "Contract address" : `$${hit.value}`,
      token: match,
      safety: response?.safety,
      settings,
      message: match ? undefined : "No DexScreener pair for that yet.",
    });
  });
}

function scheduleHide(): void {
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    hover.host.hidden = true;
  }, 220);
}

function hideCards(): void {
  hover.host.hidden = true;
  listCard.host.hidden = true;
  listArticle = null;
}

function keywordHits(state: ArticleState): KeywordHit[] {
  return state.keywords.map((keyword) => ({
    id: `${state.payload.id}:${keyword.id}`,
    keyword: keyword.pattern,
    keywordId: keyword.id,
    author: state.payload.authorHandle,
    snippet: state.payload.text.replace(/\s+/g, " ").trim().slice(0, 140),
    url: state.payload.url,
    time: Date.now(),
    tweetId: state.payload.id,
  }));
}

function narrativeEvents(tweet: TweetPayload) {
  const at = tweet.tweetedAt && Date.now() - tweet.tweetedAt < 36 * 3_600_000 ? tweet.tweetedAt : Date.now();
  const events = [
    ...tweet.cashtags.map((term) => ({ term, kind: "cashtag" as const })),
    ...tweet.addresses.map((term) => ({ term, kind: "ca" as const })),
    ...extractCandidates(tweet)
      .filter((candidate) => candidate.kind === "word" || candidate.kind === "hashtag" || candidate.kind === "phrase")
      .slice(0, 5)
      .map((candidate) => ({ term: candidate.text, kind: "word" as const })),
  ];
  return events.map((event) => ({ ...event, at, tweetId: tweet.id, author: tweet.authorHandle, url: tweet.url }));
}

function applyHighlights(buckets: Map<string, Range[]>, used: Set<string>): void {
  const registry = (CSS as unknown as { highlights?: { set: (name: string, value: Highlight) => void; delete: (name: string) => void; keys?: () => IterableIterator<string> } }).highlights;
  if (!registry) return;
  for (const [name, ranges] of buckets) {
    if (!ranges.length) continue;
    registry.set(name, new Highlight(...ranges));
  }
  if (registry.keys) {
    for (const name of registry.keys()) {
      if (name.startsWith("tc-") && !used.has(name)) registry.delete(name);
    }
  }
}

function injectHighlightStyle(): void {
  let style = document.getElementById("tc-highlight-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "tc-highlight-style";
    document.documentElement.append(style);
  }
  const rules = settings.keywords
    .filter((keyword) => keyword.enabled)
    .map((keyword) => `::highlight(${highlightName(keyword.id)}) { background-color: ${hexToRgba(safeColor(keyword.color), 0.38)}; }`);
  rules.push("::highlight(tc-ca) { background-color: rgba(214, 245, 106, 0.18); text-decoration: underline; }");
  rules.push("::highlight(tc-tag) { background-color: rgba(142, 200, 255, 0.18); text-decoration: underline; }");
  style.textContent = rules.join("\n");
}

function highlightName(id: string): string {
  return `tc-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function rangeOf(node: Text, start: number, end: number): Range {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return range;
}

function pushRange(ranges: Map<string, Range[]>, name: string, range: Range): void {
  const list = ranges.get(name) ?? [];
  list.push(range);
  ranges.set(name, list);
}

function pill(text: string, kind: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tc-pill";
  button.dataset.kind = kind;
  button.textContent = text;
  return button;
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const position = doc.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = doc.caretRangeFromPoint?.(x, y);
  if (!range) return null;
  return { node: range.startContainer, offset: range.startOffset };
}

function isOurMutation(mutation: MutationRecord): boolean {
  const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
  return nodes.length > 0 && nodes.every((node) => node instanceof HTMLElement && (node.classList.contains("tc-overlay") || node.classList.contains("tc-card-host") || node.id === "tc-highlight-style"));
}
