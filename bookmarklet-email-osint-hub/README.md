# 📧 Email OSINT Hub Bookmarklet

Collects every email address on the page you have open, including those hidden by **Cloudflare email obfuscation** (`[email protected]`). It then builds pivot links for one address across breach, identity, search-engine, domain and Proton key-server services.

The bookmarklet only builds links. It makes no network request, and the address leaves your browser only when you click a link.

![Email OSINT Hub on a contact page](../assets/screenshots/email-osint-hub.png)

## Where addresses come from

| Source | How |
|--------|-----|
| Cloudflare obfuscation | Decodes `data-cfemail` attributes and `/cdn-cgi/l/email-protection#…` links. The first hex byte is the XOR key for the rest. |
| `mailto:` links | URL-decoded, query string dropped |
| Visible text | Regex over the page text. Retina image names such as `logo@2x.png` are ignored. |
| Your selection | If you select an address before clicking, it is preloaded |

## Services

| Group | Links |
|-------|-------|
| Breaches & leaks | Have I Been Pwned, Intelligence X, DeHashed |
| Accounts & identity | Epieos, Hunter email verifier, GitHub commit search, Gravatar profile + Gravatar API (JSON) |
| Search engines | Exact-match `"address"` on Google, Bing, DuckDuckGo; exact-match `"username"` (local part) on Google |
| Domain | MX records (dns.google, shows the mail provider), RDAP registry record, Hunter domain search |
| Proton public key | `api.protonmail.ch/pks/lookup?op=index`. For a Proton domain, links for the same local part on `proton.me`, `protonmail.com`, `protonmail.ch` and `pm.me` |

The Gravatar link needs the SHA-256 of the address. It is computed locally with WebCrypto, which browsers only offer on HTTPS pages, so the two Gravatar links are missing on plain-HTTP pages.

## Reading the Proton key server

The answer looks like `pub:<fingerprint>:<algo>:<bits>:<created>::`, where `created` is a Unix timestamp: the creation time of that address's key.

- **Each address has its own key.** `name@pm.me` and `name@protonmail.com` can have different dates. Use the date of the exact address you are investigating, then compare it with the siblings.
- The key server can answer for addresses that do not exist. Cross-check before you trust a date.
- It rate-limits per IP (about 10 to 15 lookups per hour).

## Features

- Lists every address found on the page as a chip; click one to switch to it
- Type any address to rebuild the links
- **Copy all links**: one URL per line, ready for the [Multi-URL Opener](../bookmarklet-multi-url-opener/)
- Run again, press Esc or click outside to close
- CSP-safe: the UI is built with DOM APIs (`createElement`, `textContent`), no `innerHTML`

## Install

**Option 1**: open [`install.html`](../install.html) and drag the button to your bookmarks bar.

**Option 2**: copy the entire `BOOKMARKLET CODE` line from [`email-osint-hub.js`](email-osint-hub.js) and paste it as the URL of a new bookmark.

## Usage

1. Open a contact page, profile, leak post or any page with addresses
2. Click the bookmarklet. The first address found is preloaded, or the one you selected
3. Open the services you need, or copy all links

## Limitations

- Some services need an account (DeHashed, Intelligence X full results, GitHub search) or show a bot check first
- The domain and RDAP links are about the address's domain. For webmail domains (gmail.com, pm.me) they tell you nothing about the person
- Addresses built by page scripts after load are found only if they are in the DOM when you click

## Privacy

100% client-side. Reads only the page you already have open and never makes a network request. Each service sees the address only when you click its link. Source is readable and auditable in [`email-osint-hub.js`](email-osint-hub.js).
