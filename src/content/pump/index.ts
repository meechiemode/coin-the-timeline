import { fillPumpForm } from "./fill";
import type { LaunchDraft } from "../../lib/launch";
import { extensionForMime } from "../../lib/images";

void boot();

async function boot(): Promise<void> {
  const stored = await chrome.storage.local.get("launchDraft");
  const draft = stored.launchDraft as LaunchDraft | undefined;
  if (!draft?.tweetUrl || Date.now() - draft.createdAt > 10 * 60_000) return;

  const image = await loadImage(draft.imageUrl);
  const started = Date.now();
  let last = fillPumpForm(document, draft, image);
  while (Date.now() - started < 12_000) {
    last = fillPumpForm(document, draft, image);
    const ready = ["name", "ticker", "description", "x"].every((key) => last.filled.includes(key));
    const imageReady = !image || last.filled.includes("image");
    if (ready && imageReady) {
      showNotice(draft, last, false);
      await chrome.storage.local.set({ launchDraft: { ...draft, applied: true } });
      return;
    }
    await delay(450);
  }
  showNotice(draft, last, true);
}

async function loadImage(url?: string): Promise<File | undefined> {
  if (!url) return undefined;
  const response = await chrome.runtime.sendMessage({ type: "FETCH_IMAGE", url });
  if (!response?.ok || typeof response.base64 !== "string") return undefined;
  const mime = typeof response.mime === "string" ? response.mime : "image/jpeg";
  const filename = typeof response.filename === "string" ? response.filename : `tweet-image.${extensionForMime(mime)}`;
  const binary = atob(response.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], filename, { type: mime });
}

function showNotice(draft: LaunchDraft, result: { filled: string[]; missing: string[]; notes: string[] }, needsCopy: boolean): void {
  const host = document.createElement("div");
  host.id = "tc-pump-notice";
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .box { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 300px;
      background: #14191e; color: #e7eeea; border: 1px solid #313a43; border-radius: 14px; padding: 12px;
      font: 13px/1.4 "Avenir Next", "Segoe UI", sans-serif; box-shadow: 0 16px 40px rgba(0,0,0,.4); }
    button { margin: 4px 4px 0 0; border-radius: 999px; border: 1px solid #313a43; background: #1e252c; color: #e7eeea; padding: 6px 8px; cursor: pointer; }
    p { margin: 0 0 8px; }
    .muted { color: #a7b2ac; font-size: 12px; }
  `;
  const box = document.createElement("div");
  box.className = "box";
  const title = document.createElement("p");
  title.textContent = needsCopy ? "Some fields could not be filled." : "Draft filled from the tweet.";
  const body = document.createElement("p");
  body.className = "muted";
  body.textContent = "Review everything, then press Create yourself. Nothing was submitted, and no wallet is connected or signed.";
  box.append(title, body);
  if (result.notes.length) {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = result.notes.join(" ");
    box.append(note);
  }
  if (needsCopy) {
    for (const [label, value] of [
      ["Name", draft.name],
      ["Ticker", draft.ticker],
      ["Description", draft.description],
      ["X link", draft.tweetUrl],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `Copy ${label}`;
      button.addEventListener("click", () => {
        void navigator.clipboard.writeText(value).then(() => {
          button.textContent = "Copied";
        });
      });
      box.append(button);
    }
  }
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Dismiss";
  close.addEventListener("click", () => host.remove());
  box.append(close);
  root.append(style, box);
  document.documentElement.append(host);
  if (!needsCopy) window.setTimeout(() => host.remove(), 8000);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
