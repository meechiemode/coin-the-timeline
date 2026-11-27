import { escapeRegExp } from "./text";

export interface MatchFlags {
  caseSensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
}

export function validateKeyword(pattern: string, isRegex: boolean): string | null {
  const value = pattern.trim();
  if (!value) return "Enter a word or phrase.";
  if (value.length > 80) return "Keep patterns under 80 characters.";
  if (isRegex) {
    try {
      new RegExp(value, "u");
    } catch {
      return "That regular expression is not valid.";
    }
  }
  return null;
}

export function findKeywordRanges(text: string, pattern: string, flags: MatchFlags): Array<[number, number]> {
  let source = flags.isRegex ? pattern : escapeRegExp(pattern);
  let reFlags = flags.caseSensitive ? "gu" : "giu";
  if (!flags.isRegex && flags.wholeWord) {
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  }
  let expression: RegExp;
  try {
    expression = new RegExp(source, reFlags);
  } catch {
    return [];
  }
  const ranges: Array<[number, number]> = [];
  let guard = 0;
  let match: RegExpExecArray | null;
  while ((match = expression.exec(text)) && guard < 40) {
    guard += 1;
    if (match[0].length === 0) {
      expression.lastIndex += 1;
      continue;
    }
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}
