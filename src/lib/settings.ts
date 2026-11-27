export type TerminalId = "axiom" | "padre" | "dexscreener" | "pumpfun" | "photon" | "bullx";

export type FilterMode = "off" | "dim" | "hide";

export interface Keyword {
  id: string;
  pattern: string;
  isRegex: boolean;
  color: string;
  enabled: boolean;
}

export interface TerminalButtons {
  axiom: boolean;
  padre: boolean;
  dexscreener: boolean;
  pumpfun: boolean;
  photon: boolean;
  bullx: boolean;
}

export interface Settings {
  highlightEnabled: boolean;
  caHoverEnabled: boolean;
  cashtagEnabled: boolean;
  coinMatchEnabled: boolean;
  minConfidence: number;
  caseSensitive: boolean;
  wholeWord: boolean;
  filterMode: FilterMode;
  notifications: boolean;
  rpcUrl: string;
  pollIntervalSec: number;
  narrativeWindowHours: number;
  defaultTerminal: TerminalId;
  terminalButtons: TerminalButtons;
  launchButtonEnabled: boolean;
  keywords: Keyword[];
}

export const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";

export const TERMINAL_LABELS: Record<TerminalId, string> = {
  axiom: "Axiom",
  padre: "Terminal",
  dexscreener: "DexScreener",
  pumpfun: "pump.fun",
  photon: "Photon",
  bullx: "BullX",
};

export const DEFAULT_SETTINGS: Settings = {
  highlightEnabled: true,
  caHoverEnabled: true,
  cashtagEnabled: true,
  coinMatchEnabled: true,
  minConfidence: 40,
  caseSensitive: false,
  wholeWord: true,
  filterMode: "off",
  notifications: false,
  rpcUrl: DEFAULT_RPC,
  pollIntervalSec: 90,
  narrativeWindowHours: 6,
  defaultTerminal: "axiom",
  terminalButtons: {
    axiom: true,
    padre: true,
    dexscreener: true,
    pumpfun: true,
    photon: false,
    bullx: false,
  },
  launchButtonEnabled: true,
  keywords: [],
};

const TERMINALS: TerminalId[] = ["axiom", "padre", "dexscreener", "pumpfun", "photon", "bullx"];
const FILTERS: FilterMode[] = ["off", "dim", "hide"];
const COLORS = ["#d6f56a", "#8ec8ff", "#ffb35c", "#ff8fb8", "#c9b6ff", "#7ee0c6"];

export function keywordColor(index: number): string {
  return COLORS[index % COLORS.length] ?? COLORS[0];
}

export function normalizeSettings(input: unknown): Settings {
  const raw = input && typeof input === "object" ? (input as Partial<Settings>) : {};
  const buttons: Partial<TerminalButtons> = raw.terminalButtons ?? {};
  const terminalButtons = { ...DEFAULT_SETTINGS.terminalButtons };
  for (const id of TERMINALS) {
    if (typeof buttons[id] === "boolean") terminalButtons[id] = buttons[id];
  }
  const defaultTerminal = TERMINALS.includes(raw.defaultTerminal as TerminalId)
    ? (raw.defaultTerminal as TerminalId)
    : DEFAULT_SETTINGS.defaultTerminal;
  terminalButtons[defaultTerminal] = true;

  const minConfidence = numberIn(raw.minConfidence, 0, 90, DEFAULT_SETTINGS.minConfidence);
  const pollIntervalSec = numberIn(raw.pollIntervalSec, 60, 600, DEFAULT_SETTINGS.pollIntervalSec);
  const narrativeWindowHours = [1, 6, 24].includes(Number(raw.narrativeWindowHours))
    ? Number(raw.narrativeWindowHours)
    : DEFAULT_SETTINGS.narrativeWindowHours;

  return {
    highlightEnabled: bool(raw.highlightEnabled, DEFAULT_SETTINGS.highlightEnabled),
    caHoverEnabled: bool(raw.caHoverEnabled, DEFAULT_SETTINGS.caHoverEnabled),
    cashtagEnabled: bool(raw.cashtagEnabled, DEFAULT_SETTINGS.cashtagEnabled),
    coinMatchEnabled: bool(raw.coinMatchEnabled, DEFAULT_SETTINGS.coinMatchEnabled),
    minConfidence,
    caseSensitive: bool(raw.caseSensitive, DEFAULT_SETTINGS.caseSensitive),
    wholeWord: bool(raw.wholeWord, DEFAULT_SETTINGS.wholeWord),
    filterMode: FILTERS.includes(raw.filterMode as FilterMode) ? (raw.filterMode as FilterMode) : "off",
    notifications: bool(raw.notifications, DEFAULT_SETTINGS.notifications),
    rpcUrl: typeof raw.rpcUrl === "string" && raw.rpcUrl.startsWith("https://") ? raw.rpcUrl.trim() : DEFAULT_RPC,
    pollIntervalSec,
    narrativeWindowHours,
    defaultTerminal,
    terminalButtons,
    launchButtonEnabled: bool(raw.launchButtonEnabled, DEFAULT_SETTINGS.launchButtonEnabled),
    keywords: normalizeKeywords(raw.keywords),
  };
}

function normalizeKeywords(input: unknown): Keyword[] {
  if (!Array.isArray(input)) return [];
  const keywords: Keyword[] = [];
  for (const item of input.slice(0, 80)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<Keyword>;
    if (typeof row.pattern !== "string") continue;
    const pattern = row.pattern.trim();
    if (!pattern || pattern.length > 80) continue;
    const isRegex = Boolean(row.isRegex);
    if (isRegex) {
      try {
        new RegExp(pattern, "u");
      } catch {
        continue;
      }
    }
    keywords.push({
      id: typeof row.id === "string" && row.id ? row.id : crypto.randomUUID(),
      pattern,
      isRegex,
      color: typeof row.color === "string" && /^#[0-9a-fA-F]{6}$/.test(row.color) ? row.color : keywordColor(keywords.length),
      enabled: row.enabled !== false,
    });
  }
  return keywords;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
