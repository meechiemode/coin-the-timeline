export function hashString(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function safeColor(input: string, fallback = "#d6f56a"): string {
  return /^#[0-9a-fA-F]{6}$/.test(input) ? input.toLowerCase() : fallback;
}

export function hexToRgba(hex: string, alpha: number): string {
  const color = safeColor(hex);
  const n = Number.parseInt(color.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function shortAddress(value: string): string {
  if (value.length <= 12) return value;
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

export function normalizeHandle(value: string): string {
  let raw = value.trim();
  if (!raw) return "";
  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      const host = url.hostname.replace(/^www\./, "");
      if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com") {
        const segment = url.pathname.split("/").filter(Boolean)[0] ?? "";
        if (segment && !["home", "search", "share", "intent", "i", "hashtag"].includes(segment.toLowerCase())) {
          raw = segment;
        }
      }
    }
  } catch {
    // Keep the original string when it is not a URL.
  }
  raw = raw.replace(/^@+/, "").split(/[/?#]/)[0] ?? "";
  return raw.toLowerCase();
}

export function statusId(url: string): string | null {
  const match = url.match(/status(?:es)?\/(\d{6,})/);
  return match?.[1] ?? null;
}

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
