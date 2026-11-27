export interface NarrativeEvent {
  term: string;
  kind: "word" | "cashtag" | "ca";
  at: number;
  tweetId: string;
  author: string;
  url: string;
}

export interface NarrativeRow {
  term: string;
  kind: NarrativeEvent["kind"];
  count: number;
  recentCount: number;
  previousCount: number;
  authors: string[];
  sampleUrls: string[];
  rising: boolean;
}

export function aggregateNarrative(events: NarrativeEvent[], windowHours: number, now: number): NarrativeRow[] {
  const windowMs = windowHours * 3_600_000;
  const start = now - windowMs;
  const recentMs = Math.min(windowMs / 2, Math.max(30 * 60_000, windowMs / 4));
  const recentStart = now - recentMs;
  const groups = new Map<string, NarrativeRow>();

  for (const event of events) {
    if (event.at < start || event.at > now + 60_000) continue;
    const key = `${event.kind}:${event.term.toLowerCase()}`;
    let row = groups.get(key);
    if (!row) {
      row = {
        term: event.term,
        kind: event.kind,
        count: 0,
        recentCount: 0,
        previousCount: 0,
        authors: [],
        sampleUrls: [],
        rising: false,
      };
      groups.set(key, row);
    }
    row.count += 1;
    if (event.at >= recentStart) row.recentCount += 1;
    else row.previousCount += 1;
    if (event.author && !row.authors.includes(event.author) && row.authors.length < 4) row.authors.push(event.author);
    if (event.url && !row.sampleUrls.includes(event.url) && row.sampleUrls.length < 3) row.sampleUrls.push(event.url);
  }

  for (const row of groups.values()) {
    const recentRate = row.recentCount / recentMs;
    const previousMs = Math.max(windowMs - recentMs, 1);
    const previousRate = row.previousCount / previousMs;
    row.rising = row.recentCount >= 3 && (row.previousCount === 0 || recentRate > previousRate * 1.8);
  }

  return [...groups.values()].sort((a, b) => b.count - a.count || b.recentCount - a.recentCount);
}

export function pruneEvents(events: NarrativeEvent[], now: number, max = 2500): NarrativeEvent[] {
  const cutoff = now - 24 * 3_600_000;
  return events.filter((event) => event.at >= cutoff).slice(-max);
}
