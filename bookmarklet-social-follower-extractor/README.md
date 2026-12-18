# Social Follower / Following Extractor Bookmarklet

Auto-scroll an open **Followers** or **Following** list on a social site and extract every account — handle, display name, and profile URL — into a searchable, sortable HTML report. Copy the handle list, copy JSON, or download CSV / JSON. Built for OSINT, audience analysis, and archiving a follower graph before it changes.

It uses a **per-site selector config** (Twitter / X, Instagram, TikTok, GitHub, Mastodon, LinkedIn, Facebook) with a **generic profile-link fallback** for any other site, so a single bookmarklet works across platforms and survives most layout tweaks.

## Screenshot
![Social Follower / Following Extractor Interface](../assets/screenshots/social-follower-extractor.png)

## Features

### Extraction
- **DOM-scroll harvesting**: repeatedly reads the visible account rows and scrolls the list (or its modal dialog) to load more — handling the **virtualized lists** these sites use, which unmount rows as you scroll
- **Per-site config**: dedicated selectors for Twitter / X, Instagram, TikTok, GitHub, Mastodon, LinkedIn, Facebook; anything else falls back to generic profile-link harvesting (opt-in confirm)
- **Pagination support**: on paginated lists (GitHub, 50 accounts per page) each run reads one page and keeps the running total in the tab's `sessionStorage`. It then offers to open the next page, where you run it again; the report downloads on the last page, or as soon as you cancel
- **Deduplication**: keyed by handle (case-insensitive); fills in a missing display name or URL from later sightings
- **List-type detection**: labels the export `followers`, `following`, or `list` from the URL and dialog heading (English + French phrasing)
- **Reserved-path filtering**: skips non-profile links (`explore`, `reels`, `settings`, `p`, …)

### Export
- Self-contained **HTML report** with a sortable table (handle or display name, A→Z / Z→A) and a live filter over handle + name
- **Copy handles** (newline list) and **Copy JSON** buttons
- **Download CSV** and **Download JSON** buttons
- Handles and profile URLs link back to the platform
- Filenames include the platform, list type, count, and export date

## Privacy

This bookmarklet is **100% client-side**. It reads only the DOM of the list you already opened and writes the result locally via a `Blob` download. On paginated lists the running total is kept in the tab's `sessionStorage` until the report downloads. There are **no external or network calls** — the source is readable, verify it yourself.

## Installation

### Drag & Drop
Visit the [Interactive Installer](https://htmlpreview.github.io/?https://github.com/gl0bal01/bookmarklets/blob/main/install.html) and drag the **Followers / Following** button to your bookmark bar.

### Manual
1. Copy the minified JavaScript from the bottom of `social-follower-extractor.js` (the `BOOKMARKLET CODE` line)
2. Create a new bookmark in your browser
3. Paste the code as the bookmark URL

## Usage

1. Open a profile's **Followers** or **Following** list. On sites that use a pop-up (Instagram, TikTok), open the modal/dialog so the list is visible
2. Click the bookmarklet
3. Enter how many accounts to extract (default `1000`)
4. Leave the tab focused while it auto-scrolls — a status indicator in the bottom-right shows progress (`Platform · followers: X / TARGET`)
5. When it finishes (target reached, or no new accounts for several rounds), an HTML report downloads automatically

> **GitHub**: the bookmarklet asks for the count on page 1 only. At the end of each page, accept the prompt to open the next page and click the bookmarklet again there. Going back to page 1 starts a new extraction.

> Scrolling is slow by design so the site can lazy-load rows. Large lists take time. Keep the tab visible — background tabs throttle timers and may stall the scroll.

## Output Columns

| Column | Meaning |
|--------|---------|
| # | Row index |
| handle | Account handle / username (links to the profile) |
| display_name | Display name when available |
| profile_url | Absolute profile URL |

## Supported Platforms

| Platform | Notes |
|----------|-------|
| Twitter / X | `/<user>/followers` or `/following` — virtualized window list |
| Instagram | Followers/Following **dialog** — open the pop-up first |
| TikTok | Followers/Following **dialog** — open the pop-up first |
| GitHub | `?tab=followers` / `?tab=following` — **paginated**: run once per page (see Usage) |
| Mastodon | `/@user/followers` (works on most instances; reads only the account rows) |
| LinkedIn | Connections — best-effort, markup is obfuscated |
| Facebook | Friends — best-effort, markup is obfuscated |
| *anything else* | Generic profile-link fallback (opt-in confirm) |

## Browser Compatibility

Works in modern browsers (Chrome, Firefox, Edge, Safari, Brave). Must be run on the page where the list is visible.

## Limitations

- Relies on each site's **current** DOM markers; may break when a platform changes its markup. The readable source is easy to patch — selectors live in a single `PLATFORMS` config array
- Virtualized lists must be scrolled to the end; very large lists take time and may hit the site's own rate-limiting / lazy-load throttling
- X / Twitter restricts who can view full follower/following lists; you can only extract what the page shows you
- **LinkedIn** and **Facebook** markup is heavily obfuscated — results are best-effort, and the generic fallback may be more reliable on some pages
- Respect each platform's Terms of Service. Best suited to auditing **your own** account or small, authorized investigations — not mass scraping

## Contributing

Contributions welcome! Please see the main repository's [CONTRIBUTING.md](../CONTRIBUTING.md) for guidelines. Adding a new platform is usually just one entry in the `PLATFORMS` array (`host`, `row`, `link`, `handle`, `display`, optional `paged` + `next`).
