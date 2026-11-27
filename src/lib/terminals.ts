import type { TerminalId } from "./settings";
import { looksLikePumpMint } from "./addresses";

export interface LinkTarget {
  mint: string;
  pairAddress?: string;
  dexId?: string;
  source?: string;
}

const PUMP_CREATE_URL = "https://pump.fun/create";

export function pumpCreateUrl(): string {
  return PUMP_CREATE_URL;
}

export function isPumpApplicable(target: LinkTarget): boolean {
  return Boolean(
    looksLikePumpMint(target.mint) ||
      target.source === "pumpfun" ||
      (target.dexId && /pump/i.test(target.dexId)),
  );
}

export function terminalUrl(id: TerminalId, target: LinkTarget): string | null {
  const mint = target.mint;
  switch (id) {
    case "axiom":
      return `https://axiom.trade/t/${mint}`;
    case "padre":
      return `https://trade.padre.gg/trade/solana/${mint}`;
    case "dexscreener":
      return `https://dexscreener.com/solana/${target.pairAddress || mint}`;
    case "pumpfun":
      return isPumpApplicable(target) ? `https://pump.fun/coin/${mint}` : null;
    case "photon":
      return `https://photon-sol.tinyastro.io/en/lp/${mint}`;
    case "bullx":
      return `https://neo.bullx.io/terminal?chainId=1399811149&address=${encodeURIComponent(mint)}`;
    default:
      return null;
  }
}

export function solscanUrl(mint: string): string {
  return `https://solscan.io/token/${mint}`;
}

export function birdeyeUrl(mint: string): string {
  return `https://birdeye.so/token/${mint}?chain=solana`;
}

export function visibleTerminals(
  buttons: Record<TerminalId, boolean>,
  defaultTerminal: TerminalId,
  target: LinkTarget,
): TerminalId[] {
  const order: TerminalId[] = ["axiom", "padre", "dexscreener", "pumpfun", "photon", "bullx"];
  const enabled = order.filter((id) => (buttons[id] || id === defaultTerminal) && terminalUrl(id, target));
  const rest = enabled.filter((id) => id !== defaultTerminal);
  return enabled.includes(defaultTerminal) ? [defaultTerminal, ...rest] : enabled;
}
