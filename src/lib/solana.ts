import { assertRpcUrl } from "./net";

export interface SafetyReport {
  ok: boolean;
  unavailableReason?: string;
  mintAuthority: "present" | "none" | "unknown";
  freezeAuthority: "present" | "none" | "unknown";
  top10Pct?: number;
  lines: string[];
}

export function emptySafety(reason: string): SafetyReport {
  return {
    ok: false,
    unavailableReason: reason,
    mintAuthority: "unknown",
    freezeAuthority: "unknown",
    lines: [reason, "LP lock status is not available from the public sources used here."],
  };
}

export function safetyLines(report: SafetyReport): string[] {
  if (!report.ok) return report.lines;
  const lines = [
    report.mintAuthority === "none"
      ? "Mint authority: none on the mint account"
      : report.mintAuthority === "present"
        ? "Mint authority: set"
        : "Mint authority: unknown",
    report.freezeAuthority === "none"
      ? "Freeze authority: none on the mint account"
      : report.freezeAuthority === "present"
        ? "Freeze authority: set"
        : "Freeze authority: unknown",
  ];
  if (report.top10Pct != null) {
    lines.push(`Top 10 accounts: ${report.top10Pct.toFixed(1)}% of supply (includes pools and program accounts)`);
  } else {
    lines.push("Top 10 accounts: unavailable");
  }
  lines.push("LP lock status is not available from the public sources used here.");
  return lines;
}

interface RpcResponse {
  id?: number;
  result?: {
    value?: unknown;
  };
  error?: { message?: string; code?: number };
}

export async function fetchSafety(fetchImpl: typeof fetch, rpcUrl: string, mint: string): Promise<SafetyReport> {
  let endpoint: URL;
  try {
    endpoint = assertRpcUrl(rpcUrl);
  } catch (error) {
    return emptySafety(error instanceof Error ? error.message : "RPC URL was rejected.");
  }

  const body = [
    { jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] },
    { jsonrpc: "2.0", id: 2, method: "getTokenSupply", params: [mint] },
    { jsonrpc: "2.0", id: 3, method: "getTokenLargestAccounts", params: [mint] },
  ];

  const payload = await rpcCall(fetchImpl, endpoint.toString(), body);
  if (payload.rateLimited) return emptySafety("On-chain signals unavailable (RPC rate limit).");
  if (!payload.ok) return emptySafety("On-chain signals unavailable.");

  const rows = asRpcRows(payload.value);
  if (rows.some((row) => row.error?.code === 429 || /rate|limit|too many/i.test(row.error?.message || ""))) {
    return emptySafety("On-chain signals unavailable (RPC rate limit).");
  }
  let byId = new Map(rows.map((row) => [row.id, row]));
  let account = mintAccount(byId.get(1));
  if (!account) {
    const single = await rpcCall(fetchImpl, endpoint.toString(), body[0]);
    if (single.rateLimited) return emptySafety("On-chain signals unavailable (RPC rate limit).");
    const singleRows = asRpcRows(single.value);
    if (singleRows.some((row) => row.error?.code === 429)) return emptySafety("On-chain signals unavailable (RPC rate limit).");
    byId = new Map([[1, singleRows[0] ?? { id: 1 }]]);
    account = mintAccount(byId.get(1));
  }
  if (!account) return emptySafety("On-chain signals unavailable for this account.");
  const info = account;

  const supplyRow = byId.get(2)?.result?.value as { uiAmount?: number } | undefined;
  const largest = byId.get(3)?.result?.value as Array<{ uiAmount?: number }> | undefined;
  const supply = typeof supplyRow?.uiAmount === "number" ? supplyRow.uiAmount : undefined;
  let top10Pct: number | undefined;
  if (supply && supply > 0 && Array.isArray(largest)) {
    const held = largest.slice(0, 10).reduce((sum, row) => sum + (row.uiAmount || 0), 0);
    top10Pct = (held / supply) * 100;
  }

  const report: SafetyReport = {
    ok: true,
    mintAuthority: info.mintAuthority ? "present" : "none",
    freezeAuthority: info.freezeAuthority ? "present" : "none",
    lines: [],
  };
  if (top10Pct != null) report.top10Pct = top10Pct;
  report.lines = safetyLines(report);
  return report;
}

async function rpcCall(fetchImpl: typeof fetch, url: string, body: unknown): Promise<{ ok: boolean; rateLimited: boolean; value: unknown }> {
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 429) return { ok: false, rateLimited: true, value: null };
    if (!response.ok) return { ok: false, rateLimited: false, value: null };
    return { ok: true, rateLimited: false, value: await response.json() };
  } catch {
    return { ok: false, rateLimited: false, value: null };
  }
}

function asRpcRows(value: unknown): RpcResponse[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((row): row is RpcResponse => Boolean(row) && typeof row === "object");
}

function mintAccount(row: RpcResponse | undefined): { mintAuthority?: string | null; freezeAuthority?: string | null } | null {
  const value = row?.result?.value as
    | { data?: { parsed?: { type?: string; info?: { mintAuthority?: string | null; freezeAuthority?: string | null } } } }
    | null
    | undefined;
  if (!value?.data?.parsed || value.data.parsed.type !== "mint") return null;
  return value.data.parsed.info ?? null;
}
