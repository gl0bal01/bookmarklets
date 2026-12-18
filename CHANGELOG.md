# Changelog

## 2026-12-18
Fixes found by running every unreleased tool on live public pages.
- Social Follower / Following Extractor v1.1.0. GitHub pagination never worked: the Next link is `<a rel="nofollow">Next</a>` (the selector looked for `a.next_page` / `a[rel="next"]`), and clicking it is a full page load that kills the script. Each run now reads one page, keeps the running total in the tab's `sessionStorage` and offers to open the next page, where you run it again; the report downloads on the last page or when you cancel. GitHub display names no longer include the handle (`.Link--primary` only), and `@mentions` inside bios are no longer counted as accounts. Mastodon reads only the account rows (v5 `[role=feed] article`, v4 `.account`), so sidebar links such as "Administered by" are no longer counted. Added the missing README screenshot.
- Timestamp Revealer v1.2.0. Snapchat no longer serves `__NEXT_DATA__`; the handler now reads the `uploadDate` of the schema.org JSON-LD (`VideoObject`, `ItemList`) and badges Spotlight and Story/Highlight tiles. On a single Spotlight page it shows the upload date in a modal.
- User ID Extractor v1.1.0. Snapchat reads the schema.org `ProfilePage` JSON-LD (name, username, followers, profile created/modified) instead of the removed `__NEXT_DATA__`. VK accepts vk.ru, where vk.com now redirects. Instagram's login page (`/accounts/…`, shown when logged out) gives a clean "no profile data" error instead of a bogus `@accounts` result.

## 2026-12-17
- Added Email OSINT Hub bookmarklet (v1.0.0). It collects the email addresses on the open page (`mailto:` links, visible text, Cloudflare `data-cfemail` and `/cdn-cgi/l/email-protection#` links, decoded locally) and builds pivot links for one address: HIBP, Intelligence X, DeHashed, Epieos, Hunter, GitHub commit search, Gravatar (SHA-256 via WebCrypto, HTTPS pages only), exact-match Google/Bing/DuckDuckGo, MX (dns.google), RDAP and Hunter for the domain, and Proton key-server lookups. For a Proton domain the key links cover the same local part on proton.me, protonmail.com, protonmail.ch and pm.me, because each address has its own key and creation date. Links only, no network request. Copy all links feeds the Multi-URL Opener.
- install.html: fixed two card wrappers. The Social Follower / Following Extractor card was missing its `bookmarklet` / `bookmarklet-header` divs, and the Timestamp Revealer card opened them twice.

## 2026-12-16
- Domain OSINT Hub v2.1.0: 6 new services. WHOIS & Registration gets RDAP (rdap.org, current registry record), who.is History (free first-registration summary, flags lapses), WhoisFreaks History (oldest record free) and SecurityTrails WHOIS History (account). Technology & Content gets the Wayback CDX API: URL map (`collapse=urlkey`) and first capture. The Passive Reconnaissance preset now includes Wayback CDX URL Map and who.is History. The point: RDAP alone shows the *latest* creation date after a lapse and re-registration, so a history service is needed to get the original one.
- Timestamp Revealer v1.1.0: Telegram support. Annotates every message of a public `t.me/s/<channel>` preview and reads message #1 ("Channel created") as the channel creation date, shown in a modal. On other `t.me` pages it offers, after a confirm, to open `t.me/s/<channel>?before=2`. Minified version regenerated with terser 5 (`-c -m`, the same output as before for the unchanged code).

## 2026-08-25
- Social Follower / Following Extractor v1.0.2 — fixed real-world extraction bugs found by running the minified bookmarklet against realistic DOM fixtures for all eight platform configs (jsdom harness): Facebook results were flooded by site-chrome links (`l.php` sponsored redirects, `legal`, `story.php`, …) which also crowded real profiles out of the report — the reserved-segment filter now covers ~40 additional Facebook permalink/chrome endpoints; Twitter/X display names were the concatenated anchor text (`Alice A@alice_`) and now come from the name span, skipping the handle span, "·" and "Follows you" badges; TikTok display names duplicated the handle and now skip the leading username span. All fixture tests pass for X, Instagram, TikTok, GitHub, Mastodon, LinkedIn, Facebook and the generic fallback.
- EXIF Image Checker v2.0.0 — the tool now parses metadata itself instead of handing you a copy/paste workflow: every inventoried image is fetched (browser cache, CORS-permitting, concurrency-capped, confirm above 50) and parsed in-page by a self-contained reader for JPEG APP1 (TIFF IFD0 + Exif IFD + GPS IFD), PNG tEXt/eXIf chunks and WebP EXIF chunks. GPS DMS rationals convert to signed decimal degrees with a maps link; per-image status (EXIF / clean / CORS-blocked) with an "Only with metadata" filter and per-row re-Check. exif.tools / FotoForensics buttons remain only as the fallback for CORS-blocked images. Image refetching is documented as the repo's newest network-call exception.

## 2026-08-24
- Added Timestamp Revealer bookmarklet (v1.0.0) — reveals exact post timestamps hidden behind relative dates ("2h", "3d ago"). One bookmarklet for four platforms: Instagram (`<time>` datetime attributes), TikTok (Unix timestamp decoded from the first 31 bits of the numeric video/photo ID, plus a single-URL decode modal), Snapchat (`__NEXT_DATA__` Spotlight/Story timestamps) and Poshmark (`__INITIAL_STATE__` listing dates). Inline UTC/local/age badges, red flag under 7 days, toggle to remove. 100% client-side.
- Added User ID Extractor bookmarklet (v1.0.0) — pulls the hidden numeric ID / DID and profile facts (display name, avatar, creation date, followers) from an open profile page on ten platforms: Facebook, Instagram, X/Twitter, Bluesky, Threads, TikTok, Snapchat, VK, Telegram and SoundCloud. Copy ID / Copy JSON report modal, closes with × or Escape. Reads only embedded page state; the single same-origin exception (Bluesky server-rendered DID re-fetch) is documented in its README.

## 2026-08-20
- Added EXIF Image Checker bookmarklet (v1.0.0) — inventories every external image on a page (`<img>`, srcset with largest-candidate selection, `data-src`-style lazy attributes, `<picture>` sources, video posters, CSS background images), resolves and dedupes URLs, and offers one-click copy for EXIF analysis in exif.tools / FotoForensics. Direct exif.tools deep links were deliberately avoided: the service returns 410 for appended URLs and accepts images only via its own URL field.
- Social Follower / Following Extractor v1.0.1 — canceling the count prompt now aborts instead of running with the 1000 default; invalid/zero input alerts and aborts instead of silently extracting nothing; pagination retries capped at 3 consecutive ineffective "Next" clicks (previously an unresponsive next link could scroll-loop forever). Minified version and installer entry regenerated.

## 2026-07-16
- Vessel Tracker (v1.3.0) — added Global Fishing Watch as a search provider across IMO, MMSI, and vessel-name lookups (`globalfishingwatch.org/map/vessel-search?qry=`).

## 2026-06-10
- Added Social Follower / Following Extractor bookmarklet (v1.0.0) — auto-scrolls an open Followers/Following list and extracts each account (handle, display name, profile URL) into a searchable, sortable HTML report with copy/CSV/JSON export. Per-site selector config for Twitter/X, Instagram, TikTok, GitHub, Mastodon, LinkedIn, and Facebook, with a generic profile-link fallback. 100% client-side, no external calls.

## 2026-06-09
- Added Page Metadata Extractor bookmarklet (v1.0.0) — dumps SEO, Open Graph, Twitter Card, Dublin Core, parsed JSON-LD, link rels, icons, and third-party script hosts into a readable report with JSON copy/download. 100% client-side.
- Added Domain TLD Scanner bookmarklet (v1.0.0) — resolves a base name across ~300 TLDs via public DoH to flag registered domains, with recheck links. First tool to make external (DNS) calls; documented as an exception to the no-external-calls design.

## 2026-06-05
- Added TripAdvisor Review Extractor bookmarklet (v1.0.0)
- Added Google Maps Review Extractor bookmarklet (v1.0.0)

## 2026-03-20
- Added Website Recon Scanner bookmarklet (v2.0.0)
- Restructured README for clarity
- Added CONTRIBUTING.md and CHANGELOG.md
- Fixed broken links across documentation

## 2025-12-29
- Updated documentation for OSINT tools collection

## 2025-09-11
- Added Vessel Tracker bookmarklet
- Added Domain OSINT Hub bookmarklet
- Added Username Generator bookmarklet
- Added Multi-URL Opener bookmarklet

## 2025-07-09
- Updated Zenodo DOI workflow

## 2025-06-21
- Added Codeberg mirror workflow

## 2025-06-16
- Added interactive installer page (drag & drop installation)
- Added URL Extractor bookmarklet
- Revamped LinkedIn OSINT Extractor bookmarklet
- Updated README

## 2025-06-13
- Initial release with Expose Hidden Content and URL Extractor bookmarklets
