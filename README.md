# Coin the Timeline

Coin the Timeline is a Chrome extension for X (x.com and twitter.com). The headline is **tweet-to-coin matching**: for each post, it looks for a Solana coin that might belong to that post even when the post has no ticker and no contract address.

It also spots words you choose, keeps a timeline narrative, watches for new pairs that match those words, and can open a pump.fun create draft from a tweet. It never buys, never signs, and never connects a wallet.

Possible matches are labeled as possible. A token is described as listing an X account only when that token’s own social link points at that exact account.

## What you see on X

- A chip on a tweet, such as **2 possible coins**, when DexScreener or the best-effort pump.fun feed returns a scored match. Open it for name, symbol, price, 24h change, market cap, FDV, liquidity, volume, pair age, buys/sells, the reasons for the score, copy-CA, and links.
- Subtle highlights on Solana addresses (base58, 32-byte, including pump.fun mints that end in `pump`) and on `$cashtags`. Hover for the same market card.
- Keyword highlights in a color you pick, plus a small badge on matching posts and an optional dim or hide for posts that do not match.
- **Launch coin** on each tweet. It opens [pump.fun/create](https://pump.fun/create) with a draft: tweet URL in the X link, a suggested name and ticker, the tweet text as the description, and the tweet image or the author’s profile photo. You review the form and press Create yourself.

The page is watched with a `MutationObserver`, so new posts from infinite scroll are picked up. Highlights use the CSS Highlight API, so the tweet text nodes stay intact. Chips sit in an overlay and do not reflow the post.

## Popup

- Recent possible coins from tweets you scrolled, with the author, snippet, and post link.
- **New pairs matching your timeline**: fresh Solana pairs whose name, symbol, or description matches a keyword or a word that is rising in your timeline. Each row has age, market cap, liquidity, volume, buys/sells, price change, copy-CA, links, neutral on-chain signals when the RPC answers, and the mention count that triggered it.
- **Timeline narrative**: top words, cashtags, and contract addresses over the last 1, 6, or 24 hours.
- Keyword list, live hit log, and a manual mint lookup.

## Screenshots

Replace these placeholders with your own captures. A short GIF of a tweet chip, the hover card, and the popup is the most useful one.

| | |
| --- | --- |
| Popup | `docs/popup.png` |
| Tweet chip and hover card | `docs/tweet-chip.png` |
| pump.fun draft filled, not submitted | `docs/launch-draft.png` |
| Walkthrough | `docs/walkthrough.gif` |

## Install (Load unpacked)

You need Chrome 120 or newer.

```bash
npm install
npm run build
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Choose the `dist` folder in this project (the folder that contains `manifest.json` after the build, not the repository root).

`npm run build` typechecks, bundles the scripts, builds the popup and settings CSS, and writes `dist/`. Load that folder. After you change the source, run `npm run build` again and press Reload on the extension card.

Tests:

```bash
npm test
```

## Settings

Open the extension’s options page from the popup.

- Tweet-to-coin matching on/off, and a minimum score (default 40 out of 99).
- Launch button on/off.
- Keyword colors, case sensitivity, whole-word matching, regex, desktop notifications, and a dim or hide filter.
- Import or export the keyword list as JSON.
- Contract-address hover and `$cashtag` lookup.
- Solana RPC URL. The default is `https://api.mainnet-beta.solana.com`. A different `https` RPC asks for a host permission. If the endpoint rate-limits, the card says the on-chain signals are unavailable and still shows market data.
- Which terminal buttons to show. **Axiom is the default.** Terminal means [Terminal by Padre](https://trade.padre.gg/). You can show Axiom and Terminal at the same time. Photon, BullX, DexScreener, and pump.fun are optional buttons. Solscan and Birdeye stay on the card as explorers.
- Narrative window and how often the background poll runs (60–600 seconds). Chrome usually will not wake the extension more often than about once a minute.

## How a tweet becomes a possible coin

From the post, the quoted post, image alt text, and the author name, the extension keeps distinctive terms: quoted phrases, hashtags, cashtags, and uncommon words. Stopwords and generic crypto words are dropped. It searches the public DexScreener API (`/latest/dex/search`, `/tokens/v1/solana/<mint>`, and `/token-profiles/latest/v1`) and, as a best effort, pump.fun’s unofficial coin feed. Only a few terms per visible tweet are searched. Results are cached, hovers are debounced, and requests are spaced so the public rate limits are respected.

The score is a sum of plain reasons, capped at 99:

| Signal | What the card says |
| --- | --- |
| Contract address is in the post | contract address appears in the tweet |
| Token socials or website point at this exact X account | token links this X account (@handle) |
| A link or description contains this post’s status id | token links this tweet |
| Token name equals a candidate | name matches "…" |
| Token symbol equals a distinctive word or cashtag | symbol matches "…" |
| Pair was created shortly after the post | launched 4 min after tweet |

A description mention or a generic short symbol is not enough on its own at the default threshold. The card never says a coin is safe, rugged, or unruggable. Mint authority and freeze authority are reported as **set** or **none on the mint account**. Top 10 accounts are a share of supply and include pools when those accounts are large. LP lock status is not available from these sources, and the card says that.

## Launch coin

Verified against the live create page on 27 Nov 2026: [https://pump.fun/create](https://pump.fun/create).

The form on that page has `#name` (“Name your coin”, under 32 characters), `#ticker` (max 10), a description textarea (under 2000 characters), an **Add social links** disclosure whose X field is filled with the tweet URL, and a file input on **Select video or image to upload**. The content script sets those values the way React inputs expect (native value setter plus `input`/`change` events) and attaches the image with a `DataTransfer` file. The image is downloaded in the extension background from `pbs.twimg.com`, because the page itself cannot read it. Profile photos use the full-size variant (the `_normal` suffix is removed).

If a field cannot be found after the page hydrates, a small overlay offers copy buttons. The script does not press Create, does not toggle Mayhem, and does not type into any private-key or wallet field.

You are responsible for the rights to any name, phrase, and image you use.

## Data sources

| Source | Role |
| --- | --- |
| [DexScreener API](https://docs.dexscreener.com/api/reference) | Prices, pairs, search, latest token profiles. No key. |
| pump.fun `frontend-api-v3.pump.fun` | **Unofficial and best-effort.** On 27 Nov 2026, `GET /coins?sort=created_timestamp&order=DESC` returned the newest coins, while `/coins/latest` and `/coins/search` returned 404. The extension uses that list and filters it locally. A 401, 403, 404, or 429 backs off for 30 minutes. DexScreener stays the source for search. |
| Solana JSON-RPC | Mint authority, freeze authority, supply, largest accounts. Your URL, default public mainnet. |
| [Axiom](https://axiom.trade/) | **Link only.** `https://axiom.trade/t/<MINT>`. Axiom’s public docs describe the terminal, not a third-party API. This extension does not call Axiom and does not use a session or cookies. |
| [Terminal by Padre](https://trade.padre.gg/) | **Link only.** `https://trade.padre.gg/trade/solana/<MINT>`. The same app is also served as Terminal at `terminal.pump.fun`. No public developer API was found, so nothing is scraped. |
| Photon | Link only. `https://photon-sol.tinyastro.io/en/lp/<MINT>` |
| BullX | Link only. `https://neo.bullx.io/terminal?chainId=1399811149&address=<MINT>`. Trading on that app was reported paused in 2026; the button is still only a link. |
| pump.fun, DexScreener, Solscan, Birdeye | Links. pump.fun coin pages are shown when the mint looks like a pump.fun coin or the pair’s DEX id says so. |

Links do not include referral codes.

## Privacy

There is no account, no analytics, no tracking pixel, and no wallet connection. Keyword lists, the hit log, the narrative, and caches stay in `chrome.storage.sync` and `chrome.storage.local`. Settings are copied to sync when Chrome accepts the size; the log stays on this browser.

Network calls, and only these, happen when a feature needs them:

- `api.dexscreener.com` for market data
- the Solana RPC you configure, for on-chain signals
- the unofficial pump.fun coin feed, until it fails
- `pbs.twimg.com` (and the related Twitter image hosts) when you press Launch coin and the draft needs an image

Axiom, Terminal, Photon, BullX, DexScreener pages, Solscan, and Birdeye are opened only when you click a link.

## Disclaimer

I have no control over the final deployment or launch of any coin. If you use Launch coin, the extension only opens pump.fun’s create page and fills a draft. You review that form and press Create yourself.

I never have access to your wallet, keys, or funds. This extension never connects to a wallet, never asks for a signature, and never touches a wallet.

You are responsible for the rights to any names, phrases, and images you use when creating a coin.

Matches are possible associations, not endorsements, and not a claim that a coin is official. The one factual exception is a line that says a token’s own listed socials point at that exact X account. That is still not a recommendation.

This is not financial advice.

## License

[MIT](LICENSE)
