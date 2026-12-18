# 🪪 User ID Extractor Bookmarklet

Pulls the **hidden identifier** — numeric user ID, DID, pk — plus profile facts (display name, avatar, creation date, follower counts) out of a social profile page you already have open. One bookmarklet, ten platforms: **Facebook, Instagram, X/Twitter, Bluesky, Threads, TikTok, Snapchat, VK, Telegram and SoundCloud**.

Numeric IDs matter in OSINT because they survive renames: `facebook.com/profile.php?id=…`, `instagram.com/uid/…`, `x.com/i/user/…`, `bsky.app/profile/did:plc:…` all resolve to the same account even after the handle changes. This tool surfaces them, with one-click copy.

![User ID Extractor report modal](../assets/screenshots/user-id-extractor.png)

## How it extracts each platform

| Platform | Data source |
|----------|-------------|
| Facebook | `userID` + profile name embedded in the page HTML |
| Instagram | meta description (name/handle), `profilePage_<id>` in page HTML, `og:image` avatar |
| X / Twitter | the profile's JSON-LD block (ID, name, handle, creation date, followers) |
| Bluesky | `did:plc:…` and profile JSON-LD in the server-rendered page (same-origin re-fetch if the SPA view lacks it) |
| Threads | deep search for the user object in `data-sjs` JSON blocks, regex fallback |
| TikTok | `__UNIVERSAL_DATA_FOR_REHYDRATION__` state (profile page **or** video-page author) |
| Snapchat | schema.org `ProfilePage` JSON-LD: name, username, followers, profile `dateCreated` / `dateModified` |
| VK | `users.get` response embedded in page scripts (ID, name, birth date, sex, last seen). Works on vk.com and vk.ru |
| Telegram | the public `t.me` page fields (title, description, subscriber count) |
| SoundCloud | `__sc_hydration` user object |

## Features

- Auto-detects the platform from the hostname
- Uniform report modal: every recovered field, avatars rendered, profile + ID URLs as links
- **Copy ID** and **Copy JSON** buttons (JSON includes page URL and extraction time for your notes)
- Close with × or `Escape`; run again to toggle the modal away
- Fails safe: unsupported site or unparsable page → clear alert, host page untouched

## Install

**Option 1** — open [`install.html`](../install.html), drag the button to your bookmarks bar.

**Option 2** — copy the entire `BOOKMARKLET CODE` line from [`user-id-extractor.js`](user-id-extractor.js) and paste it as the URL of a new bookmark.

## Usage

1. Open the profile page of the account on a supported site (it must be fully loaded; for Snapchat the account needs a public profile)
2. Click the bookmarklet — the report modal appears
3. Copy the ID or the full JSON report, then close with × or `Escape`

## Network calls

None, with one narrow exception: on **Bluesky**, if the SPA view doesn't contain the server-rendered DID, the tool re-fetches **the current bsky.app URL itself** (same-origin, `credentials: omit`) to read the static HTML. This is the same exception class as the Website Recon Scanner's same-origin requests. No third-party endpoint is ever contacted on any platform.

## Limitations

- Relies on each site's current markup and embedded state; a site update can break a platform until the extractor is adjusted
- Results depend on privacy settings — private/no-public-profile accounts expose little (Snapchat's tool reports when there is no public profile)
- Instagram's `profilePage_<id>` is best-effort on the logged-in SPA layout

## Privacy

Reads only the page you already have open (plus the one documented same-origin Bluesky re-fetch). Source is readable and auditable in [`user-id-extractor.js`](user-id-extractor.js).
