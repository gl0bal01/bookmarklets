/*!
 * Bookmarklet: Timestamp Revealer
 * Description: Reveals exact post timestamps that sites hide behind relative dates ("2h", "3d ago"). Auto-detects Instagram, TikTok, Snapchat, Poshmark and Telegram and annotates every item inline with UTC, local time and age; items younger than 7 days are flagged red. On Telegram it also finds the channel creation date.
 * Version: 1.2.0
 * Author: gl0bal01
 * Tags: osint, timestamps, instagram, tiktok, snapchat, poshmark, telegram, dom
 * Compatibility: all-browsers
 * Last Updated: 2026-12-18
 *
 * Supported platforms and techniques:
 * - Instagram   — reads the exact datetime attribute of every <time> element
 *                 (posts and comments); no API calls
 * - TikTok      — decodes the Unix timestamp embedded in the first 31 bits of
 *                 each video/photo ID (works on profile grids); on a single
 *                 /video/<id> or /photo/<id> URL it decodes the ID directly
 * - Snapchat    — maps Spotlight and Story/Highlight tiles to the uploadDate
 *                 of the page's schema.org JSON-LD (VideoObject / ItemList);
 *                 on a single Spotlight page it shows that snap's upload date
 * - Poshmark    — maps closet listing tiles to status_changed_at values in the
 *                 page's __INITIAL_STATE__ store
 * - Telegram    — annotates every message of a public t.me/s/<channel> preview
 *                 from its <time datetime>; message #1 of a channel is the
 *                 "Channel created" service message, so its date is the channel
 *                 creation date (shown in a modal). Elsewhere on t.me it offers
 *                 to open t.me/s/<channel>?before=2, the page holding message #1
 *
 * How it works:
 * - Detects the current platform from the hostname
 * - Annotates every matching item with a small dark badge:
 *   UTC time · local time · age in days (red flag when < 7 days old)
 * - Running it again removes all badges (toggle behaviour)
 *
 * Privacy: 100% client-side. Reads only the DOM/state of the page you already
 * have open. Makes no network calls of any kind (the Telegram first-message jump
 * is a normal navigation, and only after you confirm it).
 *
 * Limitations:
 * - Relies on each site's current DOM markers and embedded state; may break
 *   when a site changes markup
 * - TikTok ID decoding needs the numeric (not short-link) video/photo URL
 * - On virtualized grids, annotate after the items you care about are loaded
 *
 * Usage:
 * 1. Open a profile/feed/closet page on a supported site (let items load)
 * 2. Click the bookmarklet; badges appear under/next to each item
 * 3. Click the summary toast to dismiss it; run again to remove all badges
 */

javascript:(function () {
    try {
        const BADGE = 'ts-reveal-badge';
        const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

        /* Toggle: a second run removes previous badges and stops */
        const prev = document.querySelectorAll('.' + BADGE);
        if (prev.length) {
            for (const el of prev) el.remove();
            const old = document.getElementById('ts-reveal-status');
            if (old) old.remove();
            return;
        }

        const pad2 = n => String(n).padStart(2, '0');
        const fmtUTC = d => d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + ' UTC';
        const fmtLocal = d => d.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const validDate = ms => isFinite(ms) && ms > 0 && ms < 4102444800000; /* sanity: 1..2100 */

        /* Build one annotation badge for a date in ms; red when < 7 days old */
        const makeBadge = ms => {
            const d = new Date(ms);
            if (!validDate(ms)) return null;
            const ageMs = Date.now() - ms;
            const days = Math.floor(Math.abs(ageMs) / 86400000);
            const age = ageMs >= 0 ? days + 'd ago' : 'in ' + days + 'd';
            const recent = ageMs >= 0 && ageMs < WEEK_MS;
            const b = document.createElement('div');
            b.className = BADGE;
            b.style.cssText = 'margin:6px 0;padding:6px 10px;font:11px/1.6 "Courier New",monospace;color:#fff;background:#111;border-left:3px solid ' + (recent ? '#e03131' : '#1c7ed6') + ';border-radius:4px;text-align:left;max-width:340px;word-break:break-word';
            b.textContent = (recent ? '\u26a0 ' : '\u{1f4c5} ') + fmtUTC(d) + ' \u00b7 ' + fmtLocal(d) + ' \u00b7 ' + age;
            return b;
        };

        /* Insert a badge after an element (falls back to appending inside) */
        const addAfter = (el, badge) => {
            if (!el || !badge) return false;
            if (el.parentNode) el.parentNode.insertBefore(badge, el.nextSibling);
            else el.appendChild(badge);
            return true;
        };

        let total = 0, recentCount = 0;
        const count = ms => { total++; if (Date.now() - ms < WEEK_MS && Date.now() - ms >= 0) recentCount++; };
        const annotate = (host, ms) => { const b = makeBadge(ms); if (b && addAfter(host, b)) count(ms); };

        /* --- TikTok: Unix timestamp = first 31 bits of the numeric ID --- */
        const tiktokTs = id => {
            try {
                const bin = BigInt(id).toString(2);
                if (bin.length < 32) return null;
                const ts = parseInt(bin.slice(0, 31), 2);
                return validDate(ts * 1000) ? ts * 1000 : null;
            } catch (e) { return null; }
        };

        /* --- Snapchat: page path -> upload time (ms) from the schema.org JSON-LD blocks --- */
        const snapUploads = () => {
            const map = {};
            const add = o => {
                if (!o || !o.url || !o.uploadDate) return;
                const ms = Date.parse(o.uploadDate);
                try { if (validDate(ms)) map[new URL(o.url, location.href).pathname.replace(/\/$/, '')] = ms; } catch (e) { /* bad url */ }
            };
            for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
                let j = null;
                try { j = JSON.parse(sc.textContent); } catch (e) { continue; }
                for (const o of [].concat(j)) {
                    add(o);
                    for (const el of (o && o.itemListElement) || []) add(el && el.item ? el.item : el);
                }
            }
            return map;
        };

        const PLATFORMS = [
            {
                host: /(^|\.)instagram\.com$/, name: 'Instagram',
                run: () => {
                    let n = 0;
                    for (const el of document.querySelectorAll('time[datetime]')) {
                        const ms = Date.parse(el.getAttribute('datetime') || '');
                        if (!validDate(ms)) continue;
                        annotate(el, ms);
                        n++;
                    }
                    return n || fail('No <time> elements found. Open a post or a comment section first.');
                }
            },
            {
                host: /(^|\.)tiktok\.com$/, name: 'TikTok',
                run: () => {
                    let n = 0;
                    const cards = document.querySelectorAll('[data-e2e="user-post-item"], [data-e2e="user-repost-item"]');
                    for (const card of cards) {
                        const link = card.querySelector('a[href*="/video/"], a[href*="/photo/"]');
                        const m = link && link.getAttribute('href').match(/\/(video|photo)\/(\d+)/);
                        const ms = m ? tiktokTs(m[2]) : null;
                        if (ms === null) continue;
                        const b = makeBadge(ms);
                        if (b) { card.appendChild(b); count(ms); n++; }
                    }
                    if (n) return n;
                    /* No grid on screen: decode the current /video/<id> or /photo/<id> URL */
                    const um = location.pathname.match(/\/(video|photo)\/(\d+)/);
                    const ms = um ? tiktokTs(um[2]) : null;
                    if (ms === null) return fail('No video/photo cards found and no numeric video/photo ID in this URL. Open a profile grid or a /video/<id> page.');
                    decodeModal(um[2], ms);
                    return 1;
                }
            },
            {
                host: /(^|\.)snapchat\.com$/, name: 'Snapchat',
                run: () => {
                    const uploads = snapUploads();
                    const here = uploads[location.pathname.replace(/\/$/, '')];
                    let n = 0;
                    for (const a of document.querySelectorAll('a[href*="/spotlight/"], a[href*="/highlight/"]')) {
                        let path = '';
                        try { path = new URL(a.href).pathname.replace(/\/$/, ''); } catch (e) { continue; }
                        if (!uploads[path] || a.querySelector('.' + BADGE)) continue;
                        const b = makeBadge(uploads[path]);
                        if (b) { a.appendChild(b); count(uploads[path]); n++; }
                    }
                    if (here) { decodeModal(location.pathname.split('/').filter(Boolean).pop(), here, 'Snapchat upload date (JSON-LD)', 'Snap'); return n + 1; }
                    return n || fail('No Spotlight/Story upload dates on this page. Open a public profile (@user) or a Spotlight page and let it load.');
                }
            },
            {
                host: /(^|\.)poshmark\.com$/, name: 'Poshmark',
                run: () => {
                    const closet = window.__INITIAL_STATE__ && window.__INITIAL_STATE__.$_closet;
                    const listings = closet && closet.listingsPostData && closet.listingsPostData.data;
                    if (!listings || !listings.length) return fail('No Poshmark closet data on this page. Open a closet (listings) page and let it load.');
                    const dateMap = {};
                    for (const l of listings) if (l && l.id && l.status_changed_at) dateMap[l.id] = Date.parse(l.status_changed_at);
                    let n = 0;
                    const seen = {};
                    for (const el of document.querySelectorAll('.tiles_container [data-et-prop-listing_id]')) {
                        const lid = el.getAttribute('data-et-prop-listing_id');
                        if (!lid || seen[lid]) continue;
                        seen[lid] = true;
                        const ms = dateMap[lid];
                        if (!validDate(ms)) continue;
                        const b = makeBadge(ms);
                        if (b) { el.appendChild(b); count(ms); n++; }
                    }
                    return n || fail('No listing tiles matched the closet data. Scroll the closet and re-run.');
                }
            },
            {
                host: /^(t\.me|telegram\.me)$/, name: 'Telegram',
                run: () => {
                    const parts = location.pathname.split('/').filter(Boolean);
                    const chan = parts[0] === 's' ? parts[1] : parts[0];
                    let n = 0, created = null;
                    for (const msg of document.querySelectorAll('.tgme_widget_message[data-post]')) {
                        const t = msg.querySelector('.tgme_widget_message_date time[datetime]');
                        const ms = t ? Date.parse(t.getAttribute('datetime') || '') : NaN;
                        if (!validDate(ms)) continue;
                        const b = makeBadge(ms);
                        if (b) { (msg.querySelector('.tgme_widget_message_bubble') || msg).appendChild(b); count(ms); n++; }
                        /* Message #1 of a channel is the "Channel created" service message */
                        if (/\/1$/.test(msg.getAttribute('data-post')) && msg.classList.contains('service_message')) created = ms;
                    }
                    if (created !== null) {
                        decodeModal('@' + chan, created, 'Telegram channel created (message #1)', 'Channel');
                        return n;
                    }
                    if (!chan || !/^[A-Za-z0-9_]{4,}$/.test(chan)) return n || fail('Open a public channel page (t.me/<channel> or t.me/s/<channel>).');
                    if (new URLSearchParams(location.search).get('before') === '2') return n || fail('Message #1 of @' + chan + ' is not public (deleted, or history hidden). The oldest visible message is only an upper bound for the creation date.');
                    if (confirm('Timestamp Revealer: ' + (n ? n + ' message(s) annotated. ' : '') + 'Open the first message of @' + chan + ' ("Channel created") to get the channel creation date? Run the bookmarklet again on that page.')) location.href = 'https://t.me/s/' + encodeURIComponent(chan) + '?before=2';
                    return n;
                }
            }
        ];

        const fail = msg => { alert('Timestamp Revealer: ' + msg); return 0; };

        /* Small results modal (TikTok single-URL decode, Telegram channel creation) */
        const decodeModal = (id, ms, heading, idLabel) => {
            const d = new Date(ms);
            const days = Math.floor(Math.abs(Date.now() - ms) / 86400000);
            const box = document.createElement('div');
            box.id = 'ts-reveal-modal';
            box.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;border:1px solid #444;border-radius:10px;padding:16px 20px;font:13px/1.7 "Courier New",monospace;max-width:92vw;box-shadow:0 8px 30px rgba(0,0,0,.6)';
            const title = document.createElement('div');
            title.style.cssText = 'font-weight:bold;color:#1c7ed6;margin-bottom:8px';
            title.textContent = heading || 'TikTok URL date decode';
            box.appendChild(title);
            const rows = [
                [idLabel || 'ID', id],
                ['Unix', String(Math.floor(ms / 1000))],
                ['UTC', fmtUTC(d)],
                ['Local', fmtLocal(d)],
                ['Age', (Date.now() - ms >= 0 ? days + 'd ago' : 'in ' + days + 'd')]
            ];
            for (const r of rows) {
                const row = document.createElement('div');
                const lab = document.createElement('span');
                lab.style.color = '#999';
                lab.textContent = r[0] + ': ';
                const val = document.createElement('span');
                val.textContent = r[1];
                row.appendChild(lab); row.appendChild(val);
                box.appendChild(row);
            }
            const close = document.createElement('button');
            close.textContent = 'Close';
            close.style.cssText = 'margin-top:10px;background:#1c7ed6;color:#fff;border:0;border-radius:6px;padding:6px 16px;font:13px Arial;cursor:pointer';
            close.onclick = () => box.remove();
            box.appendChild(close);
            document.body.appendChild(box);
        };

        const cfg = PLATFORMS.find(p => p.host.test(location.hostname));
        if (!cfg) {
            alert('Timestamp Revealer: unsupported site. Use it on instagram.com, tiktok.com, snapchat.com, poshmark.com or t.me.');
            return;
        }

        cfg.run();

        if (total > 0) {
            const status = document.createElement('div');
            status.id = 'ts-reveal-status';
            status.style.cssText = 'position:fixed;bottom:15px;right:15px;z-index:2147483647;background:#111;color:#fff;padding:10px 12px;border-radius:8px;font:13px Arial;max-width:340px;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,.5)';
            status.textContent = 'Timestamp Revealer \u00b7 ' + cfg.name + ': ' + total + ' item' + (total === 1 ? '' : 's') + ' annotated' + (recentCount ? ' (' + recentCount + ' under 7 days old)' : '') + ' \u2014 click to dismiss';
            status.onclick = () => status.remove();
            document.body.appendChild(status);
        }
    } catch (e) {
        alert('Timestamp Revealer error: ' + (e && e.message ? e.message : e));
    }
})();

/*
BOOKMARKLET CODE (copy this entire line for bookmark URL):
javascript:!function(){try{const e="ts-reveal-badge",t=6048e5,o=document.querySelectorAll("."+e);if(o.length){for(const e of o)e.remove();const e=document.getElementById("ts-reveal-status");return void(e&&e.remove())}const n=e=>String(e).padStart(2,"0"),a=e=>e.getUTCFullYear()+"-"+n(e.getUTCMonth()+1)+"-"+n(e.getUTCDate())+" "+n(e.getUTCHours())+":"+n(e.getUTCMinutes())+":"+n(e.getUTCSeconds())+" UTC",r=e=>e.toLocaleString("en-US",{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"}),s=e=>isFinite(e)&&e>0&&e<41024448e5,i=o=>{const n=new Date(o);if(!s(o))return null;const i=Date.now()-o,l=Math.floor(Math.abs(i)/864e5),c=i>=0?l+"d ago":"in "+l+"d",d=i>=0&&i<t,p=document.createElement("div");return p.className=e,p.style.cssText='margin:6px 0;padding:6px 10px;font:11px/1.6 "Courier New",monospace;color:#fff;background:#111;border-left:3px solid '+(d?"#e03131":"#1c7ed6")+";border-radius:4px;text-align:left;max-width:340px;word-break:break-word",p.textContent=(d?"⚠ ":"📅 ")+a(n)+" · "+r(n)+" · "+c,p},l=(e,t)=>!(!e||!t)&&(e.parentNode?e.parentNode.insertBefore(t,e.nextSibling):e.appendChild(t),!0);let c=0,d=0;const p=e=>{c++,Date.now()-e<t&&Date.now()-e>=0&&d++},m=(e,t)=>{const o=i(t);o&&l(e,o)&&p(t)},u=e=>{try{const t=BigInt(e).toString(2);if(t.length<32)return null;const o=parseInt(t.slice(0,31),2);return s(1e3*o)?1e3*o:null}catch(e){return null}},h=()=>{const e={},t=t=>{if(!t||!t.url||!t.uploadDate)return;const o=Date.parse(t.uploadDate);try{s(o)&&(e[new URL(t.url,location.href).pathname.replace(/\/$/,"")]=o)}catch(e){}};for(const e of document.querySelectorAll('script[type="application/ld+json"]')){let o=null;try{o=JSON.parse(e.textContent)}catch(e){continue}for(const e of[].concat(o)){t(e);for(const o of e&&e.itemListElement||[])t(o&&o.item?o.item:o)}}return e},g=[{host:/(^|\.)instagram\.com$/,name:"Instagram",run:()=>{let e=0;for(const t of document.querySelectorAll("time[datetime]")){const o=Date.parse(t.getAttribute("datetime")||"");s(o)&&(m(t,o),e++)}return e||f("No <time> elements found. Open a post or a comment section first.")}},{host:/(^|\.)tiktok\.com$/,name:"TikTok",run:()=>{let e=0;const t=document.querySelectorAll('[data-e2e="user-post-item"], [data-e2e="user-repost-item"]');for(const o of t){const t=o.querySelector('a[href*="/video/"], a[href*="/photo/"]'),n=t&&t.getAttribute("href").match(/\/(video|photo)\/(\d+)/),a=n?u(n[2]):null;if(null===a)continue;const r=i(a);r&&(o.appendChild(r),p(a),e++)}if(e)return e;const o=location.pathname.match(/\/(video|photo)\/(\d+)/),n=o?u(o[2]):null;return null===n?f("No video/photo cards found and no numeric video/photo ID in this URL. Open a profile grid or a /video/<id> page."):(x(o[2],n),1)}},{host:/(^|\.)snapchat\.com$/,name:"Snapchat",run:()=>{const t=h(),o=t[location.pathname.replace(/\/$/,"")];let n=0;for(const o of document.querySelectorAll('a[href*="/spotlight/"], a[href*="/highlight/"]')){let a="";try{a=new URL(o.href).pathname.replace(/\/$/,"")}catch(e){continue}if(!t[a]||o.querySelector("."+e))continue;const r=i(t[a]);r&&(o.appendChild(r),p(t[a]),n++)}return o?(x(location.pathname.split("/").filter(Boolean).pop(),o,"Snapchat upload date (JSON-LD)","Snap"),n+1):n||f("No Spotlight/Story upload dates on this page. Open a public profile (@user) or a Spotlight page and let it load.")}},{host:/(^|\.)poshmark\.com$/,name:"Poshmark",run:()=>{const e=window.__INITIAL_STATE__&&window.__INITIAL_STATE__.$_closet,t=e&&e.listingsPostData&&e.listingsPostData.data;if(!t||!t.length)return f("No Poshmark closet data on this page. Open a closet (listings) page and let it load.");const o={};for(const e of t)e&&e.id&&e.status_changed_at&&(o[e.id]=Date.parse(e.status_changed_at));let n=0;const a={};for(const e of document.querySelectorAll(".tiles_container [data-et-prop-listing_id]")){const t=e.getAttribute("data-et-prop-listing_id");if(!t||a[t])continue;a[t]=!0;const r=o[t];if(!s(r))continue;const l=i(r);l&&(e.appendChild(l),p(r),n++)}return n||f("No listing tiles matched the closet data. Scroll the closet and re-run.")}},{host:/^(t\.me|telegram\.me)$/,name:"Telegram",run:()=>{const e=location.pathname.split("/").filter(Boolean),t="s"===e[0]?e[1]:e[0];let o=0,n=null;for(const e of document.querySelectorAll(".tgme_widget_message[data-post]")){const t=e.querySelector(".tgme_widget_message_date time[datetime]"),a=t?Date.parse(t.getAttribute("datetime")||""):NaN;if(!s(a))continue;const r=i(a);r&&((e.querySelector(".tgme_widget_message_bubble")||e).appendChild(r),p(a),o++),/\/1$/.test(e.getAttribute("data-post"))&&e.classList.contains("service_message")&&(n=a)}return null!==n?(x("@"+t,n,"Telegram channel created (message #1)","Channel"),o):t&&/^[A-Za-z0-9_]{4,}$/.test(t)?"2"===new URLSearchParams(location.search).get("before")?o||f("Message #1 of @"+t+" is not public (deleted, or history hidden). The oldest visible message is only an upper bound for the creation date."):(confirm("Timestamp Revealer: "+(o?o+" message(s) annotated. ":"")+"Open the first message of @"+t+' ("Channel created") to get the channel creation date? Run the bookmarklet again on that page.')&&(location.href="https://t.me/s/"+encodeURIComponent(t)+"?before=2"),o):o||f("Open a public channel page (t.me/<channel> or t.me/s/<channel>).")}}],f=e=>(alert("Timestamp Revealer: "+e),0),x=(e,t,o,n)=>{const s=new Date(t),i=Math.floor(Math.abs(Date.now()-t)/864e5),l=document.createElement("div");l.id="ts-reveal-modal",l.style.cssText='position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;border:1px solid #444;border-radius:10px;padding:16px 20px;font:13px/1.7 "Courier New",monospace;max-width:92vw;box-shadow:0 8px 30px rgba(0,0,0,.6)';const c=document.createElement("div");c.style.cssText="font-weight:bold;color:#1c7ed6;margin-bottom:8px",c.textContent=o||"TikTok URL date decode",l.appendChild(c);const d=[[n||"ID",e],["Unix",String(Math.floor(t/1e3))],["UTC",a(s)],["Local",r(s)],["Age",Date.now()-t>=0?i+"d ago":"in "+i+"d"]];for(const e of d){const t=document.createElement("div"),o=document.createElement("span");o.style.color="#999",o.textContent=e[0]+": ";const n=document.createElement("span");n.textContent=e[1],t.appendChild(o),t.appendChild(n),l.appendChild(t)}const p=document.createElement("button");p.textContent="Close",p.style.cssText="margin-top:10px;background:#1c7ed6;color:#fff;border:0;border-radius:6px;padding:6px 16px;font:13px Arial;cursor:pointer",p.onclick=()=>l.remove(),l.appendChild(p),document.body.appendChild(l)},b=g.find(e=>e.host.test(location.hostname));if(!b)return void alert("Timestamp Revealer: unsupported site. Use it on instagram.com, tiktok.com, snapchat.com, poshmark.com or t.me.");if(b.run(),c>0){const e=document.createElement("div");e.id="ts-reveal-status",e.style.cssText="position:fixed;bottom:15px;right:15px;z-index:2147483647;background:#111;color:#fff;padding:10px 12px;border-radius:8px;font:13px Arial;max-width:340px;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,.5)",e.textContent="Timestamp Revealer · "+b.name+": "+c+" item"+(1===c?"":"s")+" annotated"+(d?" ("+d+" under 7 days old)":"")+" — click to dismiss",e.onclick=()=>e.remove(),document.body.appendChild(e)}}catch(e){alert("Timestamp Revealer error: "+(e&&e.message?e.message:e))}}();
*/
