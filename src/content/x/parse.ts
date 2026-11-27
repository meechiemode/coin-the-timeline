import { extractAddresses, extractCashtags } from "../../lib/addresses";
import type { TweetPayload } from "../../lib/terms";
import { hashString } from "../../lib/text";

export function parseArticle(article: HTMLElement): TweetPayload | null {
  const time = article.querySelector("time");
  const permalink = time?.closest("a")?.getAttribute("href") || "";
  const id = permalink.match(/status\/(\d+)/)?.[1];
  if (!id) return null;

  const nameBlock = article.querySelector('[data-testid="User-Name"]');
  let handle = "";
  let authorName = "";
  if (nameBlock) {
    for (const anchor of nameBlock.querySelectorAll("a")) {
      const path = safePath(anchor.getAttribute("href") || "");
      if (path.length === 1 && path[0] !== "i" && path[0] !== "search") {
        handle = path[0];
        break;
      }
    }
    const texts = [...nameBlock.querySelectorAll("span")]
      .map((span) => span.textContent?.trim() || "")
      .filter((value) => value && value !== "·" && !value.startsWith("@"));
    authorName = texts[0] || handle;
  }

  const textNodes = [...article.querySelectorAll('[data-testid="tweetText"]')];
  const text = textNodes[0]?.textContent?.trim() || "";
  const quotedText = textNodes
    .slice(1)
    .map((node) => node.textContent?.trim() || "")
    .filter(Boolean)
    .join("\n");

  const imageAlt: string[] = [];
  article.querySelectorAll('[data-testid="tweetPhoto"] img').forEach((image) => {
    const alt = image.getAttribute("alt")?.trim() || "";
    if (alt && alt.toLowerCase() !== "image") imageAlt.push(alt);
  });

  const photo = article.querySelector('[data-testid="tweetPhoto"] img') as HTMLImageElement | null;
  const avatar = article.querySelector('[data-testid="Tweet-User-Avatar"] img') as HTMLImageElement | null;
  const domains: string[] = [];
  const mentions: string[] = [];
  const hrefs: string[] = [];
  article.querySelectorAll("a[href]").forEach((anchor) => {
    const raw = anchor.getAttribute("href") || "";
    if (!raw) return;
    hrefs.push(raw);
    try {
      const url = new URL(raw, location.origin);
      const host = url.hostname.replace(/^www\./, "");
      if (host && !host.endsWith("x.com") && !host.endsWith("twitter.com") && host !== "t.co") domains.push(host);
      const path = url.pathname.split("/").filter(Boolean);
      if (path.length === 1 && !path[0].includes("status")) mentions.push(path[0]);
    } catch {
      // Ignore malformed hrefs.
    }
  });

  const stamp = time?.getAttribute("datetime");
  const tweetedAt = stamp ? Date.parse(stamp) : undefined;
  const blob = `${text}\n${quotedText}\n${hrefs.join("\n")}`;
  return {
    id,
    url: handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/status/${id}`,
    text,
    authorHandle: handle,
    authorName,
    imageAlt: imageAlt.slice(0, 4),
    quotedText,
    domains: [...new Set(domains)].slice(0, 6),
    mentions: [...new Set(mentions)].slice(0, 6),
    tweetedAt: tweetedAt && Number.isFinite(tweetedAt) ? tweetedAt : undefined,
    addresses: extractAddresses(blob),
    cashtags: extractCashtags(`${text}\n${quotedText}`),
    imageUrl: photo?.currentSrc || photo?.src || undefined,
    avatarUrl: avatar?.currentSrc || avatar?.src || undefined,
    textHash: hashString(`${text}\n${quotedText}\n${hrefs.join(" ")}`),
  };
}

function safePath(href: string): string[] {
  try {
    return new URL(href, location.origin).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
}

export function tweetTextRoots(article: HTMLElement): HTMLElement[] {
  return [...article.querySelectorAll('[data-testid="tweetText"]')] as HTMLElement[];
}
