# 📷 EXIF Image Checker

Inventories **every external image** on a page — including sources that plain `<img>` scans miss — then **fetches each one and parses its metadata right in the browser**: camera make/model, dates, software, GPS coordinates with a map link. No exif.tools round-trip, no uploads. Built for OSINT image triage, CTF challenges, and verifying which full-resolution originals a page actually references.

## Screenshot

![EXIF Image Checker modal](/assets/screenshots/exif-checker.png)

## ✨ Features

### 🔍 Complete Image Discovery
- **`<img>` elements** — rendered source (`currentSrc`) plus the raw `src`
- **srcset parsing** — picks the *largest* candidate from `img srcset` and `<picture><source>` sets, so you get the full-resolution original, not the thumbnail the page happens to show
- **Lazy-load attributes** — checks `data-src`, `data-original`, and `data-lazy-src`, which frequently hold the real image behind a placeholder
- **CSS background images** — extracts every `url(...)` from computed `background-image`, catching hero art and tracking pixels that DOM image scans miss
- **Video posters** — includes `video[poster]` artwork
- **Deduplication & resolution** — every URL is resolved to absolute form and deduplicated; `data:`/`blob:` sources are skipped

### 🧬 In-Page Metadata Parsing (v2)
- **JPEG** — walks the segment structure to the APP1 `Exif\0\0` block, then parses the TIFF IFD0, Exif IFD and GPS IFD
- **PNG** — reads `tEXt` chunks (key/value text) and `eXIf` chunks (TIFF)
- **WebP** — walks the RIFF chunk structure to the `EXIF` chunk
- **GPS** — converts DMS rationals to signed decimal degrees and links them to a map
- Human-friendly units for exposure, f-number, focal length and altitude; orientation decoded
- Zero libraries, zero services — the parser is ~150 lines of readable code in [exif-checker.js](exif-checker.js)

### 📋 Per-Image Status
- **EXIF (n)** — n metadata fields found, rendered inline
- **clean** — parsable image, no metadata blocks
- **CORS-blocked** — the host doesn't allow cross-origin reads; the row keeps a **Copy URL** button plus **exif.tools** / **FotoForensics** fallback links
- **Only with metadata** filter toggle, live progress counter, and a **Check** button to (re)try single images

### 🛡️ Browser-Friendly Operation
- **CSP-safe**: built entirely with DOM APIs (`createElement`, `textContent`, `appendChild`) — no `innerHTML`, no inline handlers
- **Fail-safe**: full try/catch wrapper; double-run guard makes the bookmarklet a toggle (run again to close)
- **Clean teardown**: Escape, backdrop click, or the ✕ button remove the modal *and* its keydown listener — no listener leaks
- **Polite fetching**: concurrency capped at 4, `credentials: 'omit'`, confirmation prompt before scanning more than 50 images

## 🚀 Installation

### Method 1: Manual Bookmark Creation
1. Copy the minified bookmarklet code from the bottom of [exif-checker.js](exif-checker.js)
2. Create a new bookmark in your browser
3. Paste the code as the bookmark URL
4. Name it "EXIF Image Checker" and save

### Method 2: Drag & Drop Installation
1. Visit the [installation page](../install.html)
2. Drag the "EXIF Image Checker" button to your bookmarks bar
3. Ready to use!

## 📖 Usage

1. **Navigate** to any page containing images
2. **Click** the EXIF Image Checker bookmark — images are fetched and parsed automatically
3. **Read** the metadata inline; click the GPS link to open the location on a map
4. **Filter** with "Only with metadata" if the page is image-heavy
5. **Close** with Escape, the ✕ button, or a click on the backdrop (clicking the bookmark again also toggles it closed)

## 🔧 Network Calls — The Honest Version

This is one of the repo's documented exceptions to the no-external-calls design (alongside the Website Recon Scanner and Domain TLD Scanner):

- The bookmarklet asks **your own browser** to re-fetch the page's images (usually a cache hit) so it can read their bytes and parse metadata locally
- **Nothing is uploaded anywhere** — parsing happens in your tab; no third-party service is contacted
- Cross-origin images are only readable when the host sends `Access-Control-Allow-Origin: *` — common on CDNs (news sites, imgur, wikimedia), typically absent on social-media CDNs. That's the same-origin policy working as intended, not a bug; blocked rows fall back to Copy URL + service buttons
- v1's copy/paste workflow existed because no EXIF service accepts a GET deep link (exif.tools returns `410` for appended URLs). v2 removes the middleman entirely; the service buttons remain only for CORS-blocked images

## 🛠️ Use Cases

- **OSINT investigations**: find the full-resolution original behind responsive thumbnails and lazy-loaded feeds, then read its GPS/camera metadata without leaving the page
- **CTF competitions**: quickly enumerate image assets (including CSS-embedded ones) and check them for hidden metadata
- **Security research**: discover tracking pixels and third-party image hosts referenced only in stylesheets
- **Journalism/fact-checking**: verify which image files a page actually loads and what they reveal, before deeper forensic analysis

## 🔒 Privacy & Security

- **Metadata never leaves your browser** — parsing is local, results render locally
- The only network activity is your browser re-requesting images the page already loaded (documented above)
- **Auditable source** — the readable version in [exif-checker.js](exif-checker.js) is the source of truth; the minified line is generated from it and behaves identically

## 📄 License

MIT License — see [LICENSE](../LICENSE) for details.
