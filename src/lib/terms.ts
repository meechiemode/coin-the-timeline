export const STOPWORDS = new Set(
  `a about after again all also am an and any are as at be because been before being between both but by can could did do does doing down during each few for from further get got had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with you your yours yourself yourselves
gm gn lol lmao lmfao rt via amp im dont doesnt isnt wasnt youre theyre theres heres gonna wanna
http https www com coin token crypto memecoin meme sol solana pump fun moon buy sell ca contract address ticker just people think going really like know want need time good new now today tonight day
nft web3 airdrop launch launched launching follow retweet share please thanks thank yeah yes ok okay hey hello hi guys dude bro fam sir
the this that what when where which who why how not are was were been have has had will would could should
`.split(/\s+/).filter(Boolean),
);

const GENERIC_DOMAINS = new Set([
  "x.com",
  "twitter.com",
  "t.co",
  "pic.twitter.com",
  "youtube.com",
  "youtu.be",
  "instagram.com",
  "tiktok.com",
  "discord.com",
  "discord.gg",
  "t.me",
  "telegram.me",
  "google.com",
  "reddit.com",
  "medium.com",
]);

export interface TweetPayload {
  id: string;
  url: string;
  text: string;
  authorHandle: string;
  authorName: string;
  imageAlt: string[];
  quotedText: string;
  domains: string[];
  mentions: string[];
  tweetedAt?: number;
  addresses: string[];
  cashtags: string[];
  imageUrl?: string;
  avatarUrl?: string;
  textHash: string;
}

export interface Candidate {
  text: string;
  kind: "hashtag" | "cashtag" | "phrase" | "word" | "name" | "domain" | "alt" | "quote" | "ca";
  weight: number;
}

export function extractCandidates(tweet: Pick<TweetPayload, "text" | "authorHandle" | "authorName" | "imageAlt" | "quotedText" | "domains" | "mentions" | "cashtags" | "addresses">): Candidate[] {
  const bag: Candidate[] = [];
  const push = (text: string, kind: Candidate["kind"], weight: number) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (kind !== "cashtag" && kind !== "ca" && isNoise(key)) return;
    const existing = bag.find((item) => item.text.toLowerCase() === key);
    if (existing) {
      if (weight > existing.weight) {
        existing.weight = weight;
        existing.kind = kind;
        existing.text = clean;
      }
      return;
    }
    bag.push({ text: clean.slice(0, 48), kind, weight });
  };

  for (const tag of tweet.cashtags) push(tag, "cashtag", 10);
  for (const address of tweet.addresses) push(address, "ca", 10);

  for (const match of tweet.text.matchAll(/#([\p{L}\p{N}_]{2,40})/gu)) {
    if (match[1]) push(match[1], "hashtag", 8);
  }
  for (const match of tweet.text.matchAll(/[“"]([^”"\n]{2,80})[”"]/g)) {
    const phrase = match[1]?.trim();
    if (phrase) push(phrase, "phrase", phrase.includes(" ") ? 9 : 7);
  }
  for (const match of tweet.text.matchAll(/\b([A-Z][\p{L}\p{N}]+(?:\s+[A-Z][\p{L}\p{N}]+){1,3})\b/gu)) {
    if (match[1]) push(match[1], "phrase", 8);
  }
  for (const word of wordsOf(tweet.text)) push(word, "word", word.length >= 8 ? 6 : 5);
  if (tweet.authorName && !isNoise(tweet.authorName.toLowerCase())) push(tweet.authorName, "name", 6);
  for (const mention of tweet.mentions) {
    if (mention.toLowerCase() !== tweet.authorHandle.toLowerCase()) push(mention, "name", 5);
  }
  for (const alt of tweet.imageAlt) {
    for (const word of wordsOf(alt)) push(word, "alt", 4);
  }
  for (const domain of tweet.domains) {
    const host = domain.toLowerCase().replace(/^www\./, "");
    if (GENERIC_DOMAINS.has(host)) continue;
    const label = host.split(".")[0] ?? "";
    if (label.length >= 4) push(label, "domain", 3);
  }
  for (const word of wordsOf(tweet.quotedText)) push(word, "quote", 3);

  return bag.sort((a, b) => b.weight - a.weight).slice(0, 8);
}

export function searchTerms(candidates: Candidate[]): Candidate[] {
  return candidates.filter((candidate) => candidate.kind !== "ca" && candidate.kind !== "domain" && candidate.weight >= 5).slice(0, 3);
}

function wordsOf(text: string): string[] {
  const words: string[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu)) {
    const word = match[0];
    if (!word) continue;
    if (/^\d+$/.test(word)) continue;
    if (word.length < 4 && word !== word.toUpperCase()) continue;
    if (word.length === 3 && word === word.toUpperCase() && /[A-Z]/.test(word)) {
      words.push(word);
      continue;
    }
    if (word.length >= 4) words.push(word);
  }
  return words;
}

function isNoise(value: string): boolean {
  const token = value.toLowerCase().replace(/^[@#$]/, "");
  if (!token || token.length < 3) return true;
  if (STOPWORDS.has(token)) return true;
  return false;
}
