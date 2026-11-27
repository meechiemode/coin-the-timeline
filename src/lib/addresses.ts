const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const INDEX = new Map(ALPHABET.split("").map((char, index) => [char, index]));

export function base58Decode(value: string): Uint8Array {
  if (!value) throw new Error("empty");
  const bytes = [0];
  for (const char of value) {
    const digit = INDEX.get(char);
    if (digit === undefined) throw new Error("invalid base58");
    let carry = digit;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const char of value) {
    if (char === "1") bytes.push(0);
    else break;
  }
  return Uint8Array.from(bytes.reverse());
}

export function isValidSolanaAddress(value: string): boolean {
  if (value.length < 32 || value.length > 44) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(value)) return false;
  try {
    return base58Decode(value).length === 32;
  } catch {
    return false;
  }
}

const ADDRESS_RE = /(?<![1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{32,44})(?![1-9A-HJ-NP-Za-km-z])/g;
const CASHTAG_RE = /(?<![A-Za-z0-9$])\$([A-Za-z][A-Za-z0-9]{1,12})(?![A-Za-z0-9])/g;

export function extractAddresses(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(ADDRESS_RE)) {
    const value = match[1];
    if (value && isValidSolanaAddress(value) && !found.includes(value)) found.push(value);
  }
  return found;
}

export function extractCashtags(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(CASHTAG_RE)) {
    const value = match[1];
    if (value && !found.some((item) => item.toLowerCase() === value.toLowerCase())) found.push(value);
  }
  return found;
}

export function findAddressRanges(text: string): Array<{ start: number; end: number; value: string }> {
  const ranges = [];
  for (const match of text.matchAll(ADDRESS_RE)) {
    const value = match[1];
    if (!value || !isValidSolanaAddress(value) || match.index === undefined) continue;
    ranges.push({ start: match.index, end: match.index + value.length, value });
  }
  return ranges;
}

export function findCashtagRanges(text: string): Array<{ start: number; end: number; value: string }> {
  const ranges = [];
  for (const match of text.matchAll(CASHTAG_RE)) {
    const symbol = match[1];
    if (!symbol || match.index === undefined) continue;
    ranges.push({ start: match.index, end: match.index + symbol.length + 1, value: symbol });
  }
  return ranges;
}

export function looksLikePumpMint(mint: string): boolean {
  return mint.toLowerCase().endsWith("pump") && isValidSolanaAddress(mint);
}
