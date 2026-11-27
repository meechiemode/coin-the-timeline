import { assertRpcUrl } from "../lib/net";
import { validateKeyword } from "../lib/keywords";
import { getSettings, setSettings } from "../lib/storage";
import {
  keywordColor,
  normalizeSettings,
  type Keyword,
  type Settings,
  type TerminalId,
} from "../lib/settings";

const form = document.querySelector("#settings") as HTMLFormElement;
const status = document.querySelector("#status") as HTMLParagraphElement;
let keywords: Keyword[] = [];

void getSettings().then((settings) => {
  keywords = settings.keywords;
  writeForm(settings);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void save();
});

document.querySelector("#export")?.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: 1, keywords }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "coin-the-timeline-keywords.json";
  anchor.click();
  URL.revokeObjectURL(url);
});

document.querySelector("#import")?.addEventListener("change", (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  void file.text().then((text) => {
    try {
      const parsed = JSON.parse(text) as { keywords?: unknown };
      const list = Array.isArray(parsed) ? parsed : parsed.keywords;
      const next: Keyword[] = [];
      if (!Array.isArray(list)) throw new Error("JSON needs a keywords array.");
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const row = item as Partial<Keyword>;
        if (typeof row.pattern !== "string") continue;
        if (validateKeyword(row.pattern, Boolean(row.isRegex))) continue;
        next.push({
          id: crypto.randomUUID(),
          pattern: row.pattern.trim(),
          isRegex: Boolean(row.isRegex),
          color: typeof row.color === "string" ? row.color : keywordColor(next.length),
          enabled: row.enabled !== false,
        });
      }
      keywords = next;
      status.textContent = `Imported ${next.length} keywords. Save to keep them.`;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not read that file.";
    }
  });
});

async function save(): Promise<void> {
  const next = readForm();
  try {
    assertRpcUrl(next.rpcUrl);
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "RPC URL was rejected.";
    return;
  }
  const origin = `${new URL(next.rpcUrl).origin}/*`;
  if (origin !== "https://api.mainnet-beta.solana.com/*") {
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) {
      status.textContent = "Permission for that RPC host was not granted.";
      return;
    }
  }
  await setSettings(next);
  status.textContent = "Saved.";
}

function readForm(): Settings {
  const data = new FormData(form);
  const checked = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.checked ?? false;
  const terminal = String(data.get("defaultTerminal") || "axiom") as TerminalId;
  return normalizeSettings({
    coinMatchEnabled: checked("coinMatchEnabled"),
    minConfidence: Number(data.get("minConfidence")),
    launchButtonEnabled: checked("launchButtonEnabled"),
    highlightEnabled: checked("highlightEnabled"),
    caseSensitive: checked("caseSensitive"),
    wholeWord: checked("wholeWord"),
    notifications: checked("notifications"),
    filterMode: String(data.get("filterMode") || "off"),
    caHoverEnabled: checked("caHoverEnabled"),
    cashtagEnabled: checked("cashtagEnabled"),
    rpcUrl: String(data.get("rpcUrl") || ""),
    defaultTerminal: terminal,
    terminalButtons: {
      axiom: checked("btn-axiom"),
      padre: checked("btn-padre"),
      dexscreener: checked("btn-dexscreener"),
      pumpfun: checked("btn-pumpfun"),
      photon: checked("btn-photon"),
      bullx: checked("btn-bullx"),
    },
    narrativeWindowHours: Number(data.get("narrativeWindowHours")),
    pollIntervalSec: Number(data.get("pollIntervalSec")),
    keywords,
  });
}

function writeForm(settings: Settings): void {
  setCheck("coinMatchEnabled", settings.coinMatchEnabled);
  setValue("minConfidence", String(settings.minConfidence));
  setCheck("launchButtonEnabled", settings.launchButtonEnabled);
  setCheck("highlightEnabled", settings.highlightEnabled);
  setCheck("caseSensitive", settings.caseSensitive);
  setCheck("wholeWord", settings.wholeWord);
  setCheck("notifications", settings.notifications);
  setValue("filterMode", settings.filterMode);
  setCheck("caHoverEnabled", settings.caHoverEnabled);
  setCheck("cashtagEnabled", settings.cashtagEnabled);
  setValue("rpcUrl", settings.rpcUrl);
  setValue("defaultTerminal", settings.defaultTerminal);
  setCheck("btn-axiom", settings.terminalButtons.axiom);
  setCheck("btn-padre", settings.terminalButtons.padre);
  setCheck("btn-dexscreener", settings.terminalButtons.dexscreener);
  setCheck("btn-pumpfun", settings.terminalButtons.pumpfun);
  setCheck("btn-photon", settings.terminalButtons.photon);
  setCheck("btn-bullx", settings.terminalButtons.bullx);
  setValue("narrativeWindowHours", String(settings.narrativeWindowHours));
  setValue("pollIntervalSec", String(settings.pollIntervalSec));
}

function setCheck(name: string, value: boolean): void {
  const input = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (input) input.checked = value;
}

function setValue(name: string, value: string): void {
  const input = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
  if (input) input.value = value;
}
