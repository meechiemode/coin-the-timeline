import type { TweetPayload } from "./terms";
import type { KeywordHit } from "./storage";
import type { NarrativeEvent } from "./narrative";

export type ExtensionRequest =
  | { type: "ANALYZE_TWEET"; tweet: TweetPayload }
  | { type: "LOOKUP_MINT"; mint: string }
  | { type: "LOOKUP_SYMBOL"; symbol: string }
  | { type: "SAFETY"; mint: string }
  | { type: "KEYWORD_HITS"; hits: KeywordHit[]; fresh: boolean }
  | { type: "NARRATIVE"; events: NarrativeEvent[] }
  | { type: "POLL_NOW" }
  | { type: "FETCH_IMAGE"; url: string }
  | { type: "OPEN_TAB"; url: string };

export interface OkResponse {
  ok: true;
  [key: string]: unknown;
}
