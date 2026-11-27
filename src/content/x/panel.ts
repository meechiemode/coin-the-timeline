import { formatAge, formatCount, formatPct, formatUsd } from "../../lib/format";
import { safetyLines, type SafetyReport } from "../../lib/solana";
import type { Settings, TerminalId } from "../../lib/settings";
import { TERMINAL_LABELS } from "../../lib/settings";
import { birdeyeUrl, solscanUrl, terminalUrl, visibleTerminals } from "../../lib/terminals";
import type { TokenSnapshot } from "../../lib/pairs";
import { shortAddress } from "../../lib/text";

export interface CardToken extends TokenSnapshot {
  confidence?: number;
  reasons?: string[];
  listsAuthorAccount?: boolean;
}

const cardStyle = `
  :host { all: initial; }
  .card {
    width: 320px;
    max-height: min(70vh, 460px);
    overflow: auto;
    box-sizing: border-box;
    background: #14191e;
    color: #e7eeea;
    border: 1px solid #313a43;
    border-radius: 14px;
    padding: 12px;
    box-shadow: 0 16px 40px rgba(0,0,0,.45);
    font: 13px/1.4 "Avenir Next", "Segoe UI", sans-serif;
  }
  .row { display: flex; gap: 8px; align-items: center; }
  .logo { width: 36px; height: 36px; border-radius: 50%; background: #1e252c; object-fit: cover; }
  .name { font-weight: 700; }
  .sym { color: #a7b2ac; margin-left: 6px; }
  .conf { margin-left: auto; color: #d6f56a; font-variant-numeric: tabular-nums; font-weight: 700; }
  .metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin: 10px 0; }
  .k { color: #a7b2ac; display: block; font-size: 10px; letter-spacing: .04em; text-transform: uppercase; }
  .up { color: #3ddc97; }
  .down { color: #ff7a72; }
  .reasons { margin: 0 0 8px; padding-left: 16px; color: #d5ddd8; }
  .flag { display: inline-block; border: 1px solid #8ec8ff; color: #8ec8ff; border-radius: 999px; padding: 1px 6px; font-size: 11px; margin-bottom: 6px; }
  .links { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  a, button {
    font: 600 11px/1 "Avenir Next", "Segoe UI", sans-serif;
    border-radius: 999px;
    padding: 6px 8px;
    text-decoration: none;
    cursor: pointer;
  }
  a { color: #e7eeea; border: 1px solid #313a43; background: transparent; }
  a.primary, button.primary { background: #d6f56a; color: #101418; border-color: #d6f56a; }
  button { background: #1e252c; color: #e7eeea; border: 1px solid #313a43; }
  .signals { color: #c5d0ca; font-size: 12px; margin: 6px 0; }
  .foot { color: #8b9690; font-size: 11px; margin-top: 8px; }
  .mint { font-family: ui-monospace, monospace; font-size: 11px; color: #a7b2ac; }
`;

export function createCardHost(): { host: HTMLDivElement; root: ShadowRoot; body: HTMLDivElement } {
  const host = document.createElement("div");
  host.className = "tc-card-host";
  host.style.position = "fixed";
  host.style.zIndex = "2147483000";
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = cardStyle;
  const body = document.createElement("div");
  body.className = "card";
  root.append(style, body);
  return { host, root, body };
}

export function positionCard(host: HTMLElement, x: number, y: number): void {
  const width = 320;
  const left = Math.min(x + 12, Math.max(8, window.innerWidth - width - 12));
  let top = y + 14;
  if (top > window.innerHeight - 220) top = Math.max(8, y - 240);
  host.style.left = `${left}px`;
  host.style.top = `${top}px`;
}

export function renderTokenCard(body: HTMLElement, model: {
  heading: string;
  token?: CardToken | null;
  safety?: SafetyReport | null;
  settings: Settings;
  message?: string;
  onCopy?: (mint: string) => void;
}): void {
  body.replaceChildren();
  const heading = el("div", model.heading);
  heading.style.fontWeight = "700";
  heading.style.marginBottom = "8px";
  body.append(heading);
  if (model.message) {
    body.append(el("div", model.message));
  }
  if (!model.token) {
    body.append(foot());
    return;
  }
  const token = model.token;
  const row = document.createElement("div");
  row.className = "row";
  if (token.logo) {
    const image = document.createElement("img");
    image.className = "logo";
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.src = token.logo;
    row.append(image);
  }
  const title = document.createElement("div");
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = token.name;
  const symbol = document.createElement("span");
  symbol.className = "sym";
  symbol.textContent = token.symbol;
  title.append(name, symbol);
  row.append(title);
  if (token.confidence != null) {
    const confidence = document.createElement("div");
    confidence.className = "conf";
    confidence.textContent = String(token.confidence);
    confidence.title = "Possible-match score out of 99";
    row.append(confidence);
  }
  body.append(row);
  if (token.listsAuthorAccount) {
    const flag = document.createElement("div");
    flag.className = "flag";
    flag.textContent = "Lists this X account";
    body.append(flag);
  }
  const metrics = document.createElement("div");
  metrics.className = "metrics";
  const change = formatPct(token.change24h);
  metric(metrics, "Price", formatUsd(token.priceUsd));
  const changeNode = metric(metrics, "24h", change);
  if (token.change24h != null) changeNode.classList.add(token.change24h >= 0 ? "up" : "down");
  metric(metrics, "Mkt cap", formatUsd(token.marketCap));
  metric(metrics, "FDV", formatUsd(token.fdv));
  metric(metrics, "Liquidity", formatUsd(token.liquidityUsd));
  metric(metrics, "Volume", formatUsd(token.volume24h));
  metric(metrics, "Age", formatAge(token.pairCreatedAt));
  metric(metrics, "Buys / sells", `${formatCount(token.buys24h)} / ${formatCount(token.sells24h)}`);
  body.append(metrics);
  if (token.reasons?.length) {
    const list = document.createElement("ul");
    list.className = "reasons";
    for (const reason of token.reasons) {
      const item = document.createElement("li");
      item.textContent = reason;
      list.append(item);
    }
    body.append(list);
  }
  const links = document.createElement("div");
  links.className = "links";
  const order = visibleTerminals(model.settings.terminalButtons, model.settings.defaultTerminal, token);
  order.forEach((id, index) => {
    const href = terminalUrl(id, token);
    if (!href) return;
    links.append(anchor(labelFor(id), href, index === 0));
  });
  links.append(anchor("Solscan", solscanUrl(token.mint), false));
  links.append(anchor("Birdeye", birdeyeUrl(token.mint), false));
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy CA";
  copy.addEventListener("click", () => {
    void navigator.clipboard.writeText(token.mint).then(
      () => {
        copy.textContent = "Copied";
      },
      () => model.onCopy?.(token.mint),
    );
  });
  links.append(copy);
  body.append(links);
  const mint = document.createElement("div");
  mint.className = "mint";
  mint.textContent = shortAddress(token.mint);
  mint.title = token.mint;
  body.append(mint);
  const signals = document.createElement("div");
  signals.className = "signals";
  const lines = model.safety ? safetyLines(model.safety) : ["On-chain signals loading…"];
  for (const line of lines) signals.append(el("div", line));
  body.append(signals, foot());
}

function labelFor(id: TerminalId): string {
  if (id === "padre") return "Open in Terminal";
  if (id === "axiom") return "Open in Axiom";
  return `Open in ${TERMINAL_LABELS[id]}`;
}

function metric(parent: HTMLElement, label: string, value: string): HTMLElement {
  const wrap = document.createElement("div");
  const key = document.createElement("span");
  key.className = "k";
  key.textContent = label;
  const val = document.createElement("div");
  val.textContent = value;
  wrap.append(key, val);
  parent.append(wrap);
  return val;
}

function anchor(text: string, href: string, primary: boolean): HTMLAnchorElement {
  const link = document.createElement("a");
  link.textContent = text;
  link.href = href;
  link.target = "_blank";
  link.rel = "noreferrer noopener";
  if (primary) link.className = "primary";
  return link;
}

function el(tag: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function foot(): HTMLElement {
  const node = document.createElement("div");
  node.className = "foot";
  node.textContent = "Not financial advice. A possible match is not an endorsement.";
  return node;
}
