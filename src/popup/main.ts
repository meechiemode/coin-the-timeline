import { formatAge, formatPct, formatTime, formatUsd } from "../lib/format";
import { validateKeyword } from "../lib/keywords";
import { aggregateNarrative } from "../lib/narrative";
import { safetyLines } from "../lib/solana";
import { getLocalState, getSettings, setSettings, type CoinLogEntry, type NewPairRow } from "../lib/storage";
import { keywordColor, normalizeSettings, TERMINAL_LABELS, type Settings, type TerminalId } from "../lib/settings";
import { birdeyeUrl, solscanUrl, terminalUrl, visibleTerminals } from "../lib/terminals";
import type { ScoredMatch } from "../lib/scoring";
import { shortAddress } from "../lib/text";

const tabs = ["coins", "narrative", "keywords", "lookup"] as const;
let settings: Settings = normalizeSettings(null);

const stats = must("stats");
const coinLog = must("coin-log");
const newPairs = must("new-pairs");
const narrative = must("narrative");
const keywordList = must("keyword-list");
const keywordLog = must("keyword-log");
const keywordError = must("keyword-error");
const dataStatus = must("data-status");
const lookupResult = must("lookup-result");

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((button) => {
  button.addEventListener("click", () => showTab(button.dataset.tab || "coins"));
});
must("options").addEventListener("click", () => chrome.runtime.openOptionsPage());
must("refresh").addEventListener("click", () => {
  dataStatus.textContent = "Refreshing new pairs…";
  void chrome.runtime.sendMessage({ type: "POLL_NOW" }).then(() => render());
});
document.querySelectorAll<HTMLButtonElement>(".window").forEach((button) => {
  button.addEventListener("click", () => {
    const hours = Number(button.dataset.hours);
    if (![1, 6, 24].includes(hours)) return;
    void setSettings({ ...settings, narrativeWindowHours: hours }).then(() => render());
  });
});

const keywordForm = must("keyword-form") as HTMLFormElement;
keywordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = must("keyword-input") as HTMLInputElement;
  const isRegex = (must("keyword-regex") as HTMLInputElement).checked;
  const error = validateKeyword(input.value, isRegex);
  keywordError.textContent = error ?? "";
  if (error) return;
  const keywords = [
    ...settings.keywords,
    {
      id: crypto.randomUUID(),
      pattern: input.value.trim(),
      isRegex,
      color: keywordColor(settings.keywords.length),
      enabled: true,
    },
  ];
  input.value = "";
  void setSettings({ ...settings, keywords }).then(() => render());
});

const lookupForm = must("lookup-form") as HTMLFormElement;
lookupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const mint = (must("lookup-input") as HTMLInputElement).value.trim();
  lookupResult.replaceChildren(note("Looking up…"));
  void chrome.runtime.sendMessage({ type: "LOOKUP_MINT", mint }).then((response) => {
    lookupResult.replaceChildren();
    if (!response?.ok) {
      lookupResult.append(note(response?.error || "Lookup failed."));
      return;
    }
    lookupResult.append(tokenCard(response.match as ScoredMatch, response.safety));
  });
});

chrome.storage.onChanged.addListener(() => {
  void render();
});

void render();
showTab("coins");

async function render(): Promise<void> {
  settings = await getSettings();
  const state = await getLocalState();
  stats.textContent = `${state.stats.scanned} tweets checked · ${state.stats.matched} with possible coins · ${state.keywordLog.length} keyword hits`;
  const pump = state.pumpStatus?.pump || "";
  const dex = state.pumpStatus?.dexscreener === "error" ? "DexScreener did not respond on the last request. " : "";
  dataStatus.textContent = `${dex}${pump}`.trim();
  renderCoinLog(state.coinLog);
  renderPairs(state.newPairs);
  renderNarrative(state.narrative);
  renderKeywords();
  renderKeywordLog(state.keywordLog);
  paintWindows();
}

function renderCoinLog(entries: CoinLogEntry[]): void {
  coinLog.replaceChildren();
  if (!entries.length) {
    coinLog.append(note("Scroll X with coin matching on. Tweets that produce a possible coin show up here."));
    return;
  }
  for (const entry of entries.slice(0, 8)) {
    const block = document.createElement("article");
    block.className = "rounded-xl border border-line bg-panel p-3";
    const title = document.createElement("div");
    title.className = "mb-1 flex items-baseline justify-between gap-2 text-xs text-mute";
    const who = document.createElement("span");
    who.textContent = `@${entry.author || "unknown"} · ${formatTime(entry.at)}`;
    const link = document.createElement("a");
    link.className = "text-lime";
    link.href = entry.url;
    link.target = "_blank";
    link.rel = "noreferrer noopener";
    link.textContent = "Post";
    title.append(who, link);
    const snippet = document.createElement("p");
    snippet.className = "mb-2 text-sm";
    snippet.textContent = entry.snippet || "No text";
    block.append(title, snippet);
    for (const match of entry.matches.slice(0, 2)) block.append(tokenCard(match));
    coinLog.append(block);
  }
}

function renderPairs(rows: NewPairRow[]): void {
  newPairs.replaceChildren();
  if (!rows.length) {
    newPairs.append(note("No fresh pairs match your keywords or rising timeline words yet."));
    return;
  }
  for (const row of rows.slice(0, 8)) {
    const card = tokenCard(row.token, row.safety);
    const why = document.createElement("p");
    why.className = "mt-2 text-xs text-mute";
    why.textContent = row.triggers.map((trigger) => `${trigger.term} · ${trigger.mentionCount} mentions`).join("  ");
    card.append(why);
    newPairs.append(card);
  }
}

function renderNarrative(events: Parameters<typeof aggregateNarrative>[0]): void {
  narrative.replaceChildren();
  const rows = aggregateNarrative(events, settings.narrativeWindowHours, Date.now());
  if (!rows.length) {
    narrative.append(note("Words, cashtags, and contract addresses from posts you scroll will collect here."));
    return;
  }
  for (const kind of ["word", "cashtag", "ca"] as const) {
    const group = rows.filter((row) => row.kind === kind).slice(0, 8);
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold uppercase tracking-wide text-mute";
    heading.textContent = kind === "word" ? "Words" : kind === "cashtag" ? "Cashtags" : "Contract addresses";
    const list = document.createElement("div");
    list.className = "space-y-1";
    if (!group.length) list.append(note("None in this window."));
    for (const row of group) {
      const line = document.createElement("div");
      line.className = "flex items-center justify-between rounded-lg bg-panel px-2 py-1 text-sm";
      const label = document.createElement("span");
      label.textContent = `${row.rising ? "↑ " : ""}${kind === "cashtag" ? "$" : ""}${kind === "ca" ? shortAddress(row.term) : row.term}`;
      const count = document.createElement("span");
      count.className = "num text-mute";
      count.textContent = String(row.count);
      line.append(label, count);
      list.append(line);
    }
    narrative.append(heading, list);
  }
}

function renderKeywords(): void {
  keywordList.replaceChildren();
  if (!settings.keywords.length) {
    keywordList.append(note("Add a word you want marked on the timeline."));
    return;
  }
  settings.keywords.forEach((keyword, index) => {
    const row = document.createElement("div");
    row.className = "flex items-center gap-2 rounded-lg bg-panel px-2 py-1";
    const swatch = document.createElement("input");
    swatch.type = "color";
    swatch.value = keyword.color;
    swatch.addEventListener("input", () => {
      const keywords = settings.keywords.map((item, itemIndex) => (itemIndex === index ? { ...item, color: swatch.value } : item));
      void setSettings({ ...settings, keywords });
    });
    const label = document.createElement("span");
    label.className = "min-w-0 flex-1 truncate text-sm";
    label.textContent = keyword.isRegex ? `regex ${keyword.pattern}` : keyword.pattern;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "text-xs text-mute";
    toggle.textContent = keyword.enabled ? "On" : "Off";
    toggle.addEventListener("click", () => {
      const keywords = settings.keywords.map((item, itemIndex) => (itemIndex === index ? { ...item, enabled: !item.enabled } : item));
      void setSettings({ ...settings, keywords });
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-xs text-down";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      void setSettings({ ...settings, keywords: settings.keywords.filter((_, itemIndex) => itemIndex !== index) });
    });
    row.append(swatch, label, toggle, remove);
    keywordList.append(row);
  });
}

function renderKeywordLog(entries: Awaited<ReturnType<typeof getLocalState>>["keywordLog"]): void {
  keywordLog.replaceChildren();
  if (!entries.length) {
    keywordLog.append(note("Matches land here with the author, a snippet, and a link."));
    return;
  }
  for (const hit of entries.slice(0, 12)) {
    const row = document.createElement("article");
    row.className = "rounded-lg border border-line px-2 py-2";
    const top = document.createElement("div");
    top.className = "flex justify-between text-xs text-mute";
    const name = document.createElement("span");
    name.textContent = `${hit.keyword} · @${hit.author || "unknown"}`;
    const when = document.createElement("span");
    when.textContent = formatTime(hit.time);
    top.append(name, when);
    const snippet = document.createElement("p");
    snippet.className = "text-sm";
    snippet.textContent = hit.snippet;
    const link = document.createElement("a");
    link.className = "text-xs text-lime";
    link.href = hit.url;
    link.target = "_blank";
    link.rel = "noreferrer noopener";
    link.textContent = "Open post";
    row.append(top, snippet, link);
    keywordLog.append(row);
  }
}

function tokenCard(token: ScoredMatch, safety?: { ok: boolean; lines: string[] }): HTMLElement {
  const card = document.createElement("article");
  card.className = "rounded-xl border border-line bg-panel2 p-2";
  const head = document.createElement("div");
  head.className = "flex items-center gap-2";
  if (token.logo) {
    const image = document.createElement("img");
    image.src = token.logo;
    image.alt = "";
    image.width = 28;
    image.height = 28;
    image.className = "h-7 w-7 rounded-full bg-ink object-cover";
    image.referrerPolicy = "no-referrer";
    head.append(image);
  }
  const title = document.createElement("div");
  title.className = "min-w-0 flex-1";
  const name = document.createElement("div");
  name.className = "truncate text-sm font-semibold";
  name.textContent = `${token.name} $${token.symbol}`;
  const sub = document.createElement("div");
  sub.className = "num text-xs text-mute";
  const change = formatPct(token.change24h);
  sub.textContent = `${formatUsd(token.priceUsd)}  ${change}  ${formatAge(token.pairCreatedAt)}`;
  if (token.confidence != null) sub.textContent += `  ·  ${token.confidence}`;
  title.append(name, sub);
  head.append(title);
  card.append(head);
  const statsLine = document.createElement("p");
  statsLine.className = "num mt-1 text-xs text-mute";
  statsLine.textContent = `MCap ${formatUsd(token.marketCap)}  FDV ${formatUsd(token.fdv)}  Liq ${formatUsd(token.liquidityUsd)}  Vol ${formatUsd(token.volume24h)}`;
  card.append(statsLine);
  if (token.reasons?.length) {
    const reasons = document.createElement("ul");
    reasons.className = "mt-1 list-disc pl-4 text-xs text-mute";
    for (const reason of token.reasons) {
      const item = document.createElement("li");
      item.textContent = reason;
      reasons.append(item);
    }
    card.append(reasons);
  }
  if (token.listsAuthorAccount) card.append(note("Token lists this X account."));
  const links = document.createElement("div");
  links.className = "mt-2 flex flex-wrap gap-1";
  const ids = visibleTerminals(settings.terminalButtons, settings.defaultTerminal, token);
  ids.forEach((id, index) => {
    const href = terminalUrl(id, token);
    if (href) links.append(linkButton(buttonLabel(id), href, index === 0));
  });
  links.append(linkButton("Solscan", solscanUrl(token.mint), false));
  links.append(linkButton("Birdeye", birdeyeUrl(token.mint), false));
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "rounded-full border border-line px-2 py-1 text-[11px]";
  copy.textContent = `Copy ${shortAddress(token.mint)}`;
  copy.addEventListener("click", () => {
    void navigator.clipboard.writeText(token.mint).then(() => {
      copy.textContent = "Copied";
    });
  });
  links.append(copy);
  card.append(links);
  if (safety) {
    const lines = document.createElement("div");
    lines.className = "mt-1 text-[11px] text-mute";
    for (const line of safetyLines(safety as Parameters<typeof safetyLines>[0])) lines.append(note(line));
    card.append(lines);
  }
  return card;
}

function buttonLabel(id: TerminalId): string {
  if (id === "axiom") return "Open in Axiom";
  if (id === "padre") return "Open in Terminal";
  return `Open in ${TERMINAL_LABELS[id]}`;
}

function linkButton(text: string, href: string, primary: boolean): HTMLAnchorElement {
  const anchor = document.createElement("a");
  anchor.textContent = text;
  anchor.href = href;
  anchor.target = "_blank";
  anchor.rel = "noreferrer noopener";
  anchor.className = primary
    ? "rounded-full bg-lime px-2 py-1 text-[11px] font-semibold text-ink"
    : "rounded-full border border-line px-2 py-1 text-[11px]";
  return anchor;
}

function paintWindows(): void {
  document.querySelectorAll<HTMLButtonElement>(".window").forEach((button) => {
    const on = Number(button.dataset.hours) === settings.narrativeWindowHours;
    button.classList.toggle("bg-lime", on);
    button.classList.toggle("text-ink", on);
  });
}

function showTab(name: string): void {
  for (const tab of tabs) {
    must(`panel-${tab}`).classList.toggle("hidden", tab !== name);
  }
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((button) => {
    const on = button.dataset.tab === name;
    button.classList.toggle("bg-panel", on);
    button.classList.toggle("text-mute", !on);
    button.classList.toggle("font-semibold", on);
  });
}

function note(text: string): HTMLParagraphElement {
  const node = document.createElement("p");
  node.className = "text-xs text-mute";
  node.textContent = text;
  return node;
}

function must(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}
