# 📅 Timestamp Revealer Bookmarklet

Reveals the **exact timestamps** that social platforms hide behind relative dates ("2h", "3d ago"). One bookmarklet, five platforms: it auto-detects **Instagram, TikTok, Snapchat, Poshmark and Telegram** and annotates every visible item inline with the UTC time, your local time and its age — items **younger than 7 days are flagged red** for quick recency triage.

Built for OSINT timeline work, account-activity analysis and CTF challenges where "when was this posted?" matters.

![Timestamp Revealer on a TikTok profile](../assets/screenshots/timestamp-revealer.png)

## How it decodes each platform

| Platform | Technique |
|----------|-----------|
| Instagram | Reads the exact `datetime` attribute of every `<time>` element (posts + comments) |
| TikTok | Decodes the Unix timestamp embedded in the **first 31 bits of the numeric video/photo ID** (BigInt math, works on profile grids); on a `/video/<id>` or `/photo/<id>` URL it decodes the ID directly into a report modal |
| Snapchat | Maps Spotlight and Story/Highlight tiles to the `uploadDate` of the page's schema.org JSON-LD (`VideoObject` / `ItemList`). On a single Spotlight page it shows that snap's upload date in a modal |
| Poshmark | Maps closet listing tiles to `status_changed_at` values in the page's `__INITIAL_STATE__` store |
| Telegram | Annotates every message of a public `t.me/s/<channel>` preview from its `<time datetime>`. Message #1 of a channel is the **"Channel created"** service message, so its date is the **channel creation date**, shown in a modal. On any other `t.me` page it offers (after a confirm) to open `t.me/s/<channel>?before=2`, the page that holds message #1 |

No APIs, no login tricks — everything comes from data the page already contains. The TikTok decoder in particular works offline on any numeric TikTok ID, because the timestamp is mathematically embedded in the ID itself.

## Features

- Auto-detects the platform from the hostname — nothing to configure
- Inline dark badges: `UTC date-time · local date-time · age in days`
- Red flag + ⚠ marker on anything under 7 days old
- Toggle behaviour: run again to remove all badges
- Summary toast with annotated/recent counts (click to dismiss)
- 100% client-side, zero network calls, CSP-safe (DOM APIs only)

## Install

**Option 1** — open [`install.html`](../install.html), drag the button to your bookmarks bar.

**Option 2** — copy the entire `BOOKMARKLET CODE` line from [`timestamp-revealer.js`](timestamp-revealer.js) and paste it as the URL of a new bookmark.

## Usage

1. Open a profile, feed, Spotlight page or closet on a supported site and let the items load (scroll first on virtualized grids)
2. Click the bookmarklet — badges appear under each item
3. Read the exact times; run the bookmarklet again to clean up

**Tips**

- Instagram: works on post pages and comment sections (every comment's `time` element is annotated)
- TikTok: on a profile grid each card gets a badge; on a single video page you get a decode modal with the ID, Unix timestamp and both date formats
- Poshmark: run it on a closet page after the listings render
- Telegram: on `t.me/<channel>` click it once, accept the prompt to jump to the first message, then click it again there to get the creation date

## Limitations

- Depends on each site's current DOM markers and embedded state — markup changes can break a platform until selectors are updated
- TikTok decoding needs numeric (not short-link) video/photo IDs
- On infinite-scroll grids, load the items you care about before running
- Telegram creation date needs message #1 to be public. If it was deleted or the channel hides its history, the tool says so: the oldest visible message is then only an upper bound for the creation date

## Privacy

100% client-side. Reads only the page you already have open and never makes a network request. The Telegram first-message jump is an ordinary page navigation, made only after you confirm it. Source is readable and auditable in [`timestamp-revealer.js`](timestamp-revealer.js).
