const DATA_HOSTS = new Set(["api.dexscreener.com", "frontend-api-v3.pump.fun", "frontend-api.pump.fun"]);

const BLOCKED_RPC_HOSTS = [
  "axiom.trade",
  "trade.padre.gg",
  "padre.gg",
  "terminal.pump.fun",
  "photon-sol.tinyastro.io",
  "neo.bullx.io",
  "bullx.io",
  "pump.fun",
  "dexscreener.com",
];

export class HostNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HostNotAllowedError";
  }
}

export function assertDataUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new HostNotAllowedError("Only https data sources are used.");
  if (!DATA_HOSTS.has(url.hostname)) throw new HostNotAllowedError(`${url.hostname} is not a public data source.`);
  return url;
}

export function assertRpcUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new HostNotAllowedError("RPC URL must start with https://");
  if (BLOCKED_RPC_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new HostNotAllowedError("That host is a trading site, not an RPC endpoint.");
  }
  return url;
}

export async function fetchPublicJson(fetchImpl: typeof fetch, url: string): Promise<unknown> {
  assertDataUrl(url);
  const response = await fetchImpl(url, {
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return response.json() as Promise<unknown>;
}

export function createGate(gapMs: number) {
  let chain: Promise<unknown> = Promise.resolve();
  let last = 0;
  return function schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const wait = Math.max(0, last + gapMs - Date.now());
      if (wait) await delay(wait);
      last = Date.now();
      return task();
    });
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

export function createTtlCache<T>(ttlMs: number, max = 200) {
  const map = new Map<string, { at: number; value: T }>();
  return {
    get(key: string, now = Date.now()): T | undefined {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (now - hit.at > ttlMs) {
        map.delete(key);
        return undefined;
      }
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key: string, value: T, now = Date.now()) {
      map.set(key, { at: now, value });
      while (map.size > max) {
        const oldest = map.keys().next().value;
        if (!oldest) break;
        map.delete(oldest);
      }
    },
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function httpStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") return error.status;
  return undefined;
}
