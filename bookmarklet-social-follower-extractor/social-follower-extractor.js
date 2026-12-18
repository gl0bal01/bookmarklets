/*!
 * Bookmarklet: Social Follower / Following Extractor
 * Description: Auto-scrolls an open Followers/Following list on social sites and extracts each account (handle, display name, profile URL) into a searchable, sortable HTML report with copy/CSV/JSON export. Per-site selector config + generic fallback.
 * Version: 1.1.0
 * Author: gl0bal01
 * Tags: osint, social-media, followers, following, scraping, dom, export
 * Compatibility: all-browsers
 * Last Updated: 2026-12-18
 *
 * Supported platforms (per-site config): Twitter / X, Instagram, TikTok, GitHub,
 * Mastodon, LinkedIn, Facebook. Any other site falls back to generic profile-link
 * harvesting (opt-in confirm).
 *
 * How it works:
 * - Detects the current platform from the hostname and picks a selector config
 * - Repeatedly reads the visible account rows into a Map (deduped by handle) and
 *   scrolls the list (or its modal dialog) to load more, because these lists are
 *   virtualized and unmount rows as you scroll
 * - Paginated lists (GitHub, 50 per page): each run reads one page and keeps the
 *   running total in sessionStorage; it offers to open the next page, where you run
 *   it again, and downloads the report on the last page (or when you cancel)
 * - Stops at your target count or when no new accounts appear for several rounds
 * - Exports a self-contained HTML report; copy handles, or download CSV / JSON
 *
 * Privacy: 100% client-side. Reads only the DOM of the list you already opened and
 * writes the result locally via a Blob download. Makes no external/network calls.
 * On paginated lists the running total is kept in this tab's sessionStorage.
 *
 * Limitations:
 * - Relies on each site's current DOM markers; may break when a site changes markup
 * - Virtualized lists must be scrolled fully; very large lists take time and may hit
 *   the site's own rate-limiting / lazy-load throttling
 * - LinkedIn and Facebook markup is heavily obfuscated; results are best-effort
 *
 * Usage:
 * 1. Open a profile's Followers or Following list (open the modal/dialog if the site
 *    uses one, e.g. Instagram / TikTok)
 * 2. Click the bookmarklet and enter how many accounts to extract
 * 3. Wait for the auto-scroll to finish; an HTML report downloads automatically
 */

javascript:(async () => {
    if (window.__followExtractRunning) { alert('Follower/Following extractor is already running on this page.'); return; }
    window.__followExtractRunning = true;
    try {
        const WAIT = 900;
        const clean = s => (s || '').replace(/\s+/g, ' ').trim();
        const txt = n => clean(n && (n.innerText || n.textContent) || '');
        const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
        const abs = u => { try { return new URL(u, location.href).href; } catch (e) { return u || ''; } };
        const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const seg = href => (href || '').split('?')[0].split('#')[0].replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '').replace(/\/$/, '');
        const RES = new Set(['', 'home', 'explore', 'notifications', 'messages', 'i', 'settings', 'search', 'hashtag', 'compose', 'about', 'tos', 'privacy', 'p', 'reel', 'reels', 'stories', 'story', 'direct', 'accounts', 'tv', 'login', 'signup', 'help', 'session', 'sessions', 'share', 'intent', 'pub', 'company', 'feed', 'groups', 'events', 'watch', 'marketplace', 'profile.php',
            /* site-chrome paths (mostly Facebook) that would otherwise flood results */
            'l.php', 'legal', 'policies', 'policy', 'terms', 'cookies', 'video', 'videos', 'photo', 'photos', 'people', 'pages', 'permalink.php', 'friends', 'find-friends', 'saved', 'bookmarks', 'gaming', 'jobs', 'notes', 'live', 'ads', 'business', 'shop', 'offers', 'games', 'ajax', 'api', 'dialog', 'oauth', 'help_center', 'privacy_center', 'language',
            /* FB permalink endpoints */
            'story.php', 'photo.php', 'video.php', 'media_set', 'albums', 'posts', 'comments']);

        const PLATFORMS = [
            {
                host: /(^|\.)x\.com$|(^|\.)twitter\.com$/,
                name: 'Twitter / X',
                row: '[data-testid="UserCell"]',
                link: el => { const a = el.querySelector('a[role="link"][href^="/"]'); return a ? abs(a.getAttribute('href').split('?')[0]) : ''; },
                handle: el => { const sp = [...el.querySelectorAll('span')].map(txt).find(t => /^@[A-Za-z0-9_]{1,15}$/.test(t)); if (sp) return sp.slice(1); const a = el.querySelector('a[role="link"][href^="/"]'); return a ? seg(a.getAttribute('href')).split('/')[0] : ''; },
                /* pick the name span itself — never the concatenated anchor text, the @handle span, "·" or "Follows you" */
                display: el => [...el.querySelectorAll('span')].map(txt).find(t => t && !/^@/.test(t) && t !== '\u00b7' && !/^follows\s/i.test(t) && !/@/.test(t)) || ''
            },
            {
                host: /(^|\.)instagram\.com$/,
                name: 'Instagram',
                row: 'div[role="dialog"] a[href^="/"]',
                link: el => abs(el.getAttribute('href').split('?')[0]),
                handle: el => seg(el.getAttribute('href')).split('/')[0],
                display: el => { const box = el.closest('li') || (el.parentElement && el.parentElement.parentElement) || el; const h = seg(el.getAttribute('href')).split('/')[0].toLowerCase(); const ss = [...box.querySelectorAll('span')].map(txt).filter(Boolean); return ss.find(t => t && t.toLowerCase() !== h && !/^@/.test(t)) || ''; }
            },
            {
                host: /(^|\.)tiktok\.com$/,
                name: 'TikTok',
                row: 'div[role="dialog"] a[href*="/@"]',
                link: el => abs(el.getAttribute('href').split('?')[0]),
                handle: el => { const m = (el.getAttribute('href') || '').match(/\/@([^/?#]+)/); return m ? m[1] : ''; },
                /* skip the leading username span; the display name is the next non-handle text */
                display: el => { const box = el.closest('li') || el.parentElement || el; const h = (el.getAttribute('href') || '').match(/\/@([^/?#]+)/); const hd = h ? h[1].toLowerCase() : ''; return [...box.querySelectorAll('span,p,h3,h4')].map(txt).find(t => t && t.toLowerCase() !== hd && !/^@/.test(t)) || ''; }
            },
            {
                host: /(^|\.)github\.com$/,
                name: 'GitHub',
                /* skip @mentions inside bios */
                row: 'a[data-hovercard-type="user"]:not(.user-mention)',
                link: el => abs(el.getAttribute('href')),
                handle: el => seg(el.getAttribute('href')).split('/')[0],
                /* the name link holds <span.Link--primary>name</span><span.Link--secondary>handle</span> */
                display: el => txt(el.querySelector('.Link--primary')),
                /* 50 per page; "Next" is a full page load, so pages are chained through sessionStorage */
                paged: true,
                next: () => [...document.querySelectorAll('a')].find(a => /^next$/i.test(txt(a)) && /[?&]page=\d+/.test(a.href))
            },
            {
                host: /(^|\.)mas\.to$|(^|\.)fosstodon\.org$|(^|\.)mastodon\./,
                name: 'Mastodon',
                /* account rows only (v5 feed articles, v4 .account), not sidebar links or bio mentions */
                row: '[role="feed"] article a[href*="/@"]:not(.mention), .account a[href*="/@"]:not(.mention)',
                link: el => abs(el.getAttribute('href') || ''),
                handle: el => { const u = el.querySelector && el.querySelector('.username'); if (u) return txt(u).replace(/^@/, ''); const m = (el.getAttribute('href') || '').match(/\/@([^/?#]+)/); return m ? m[1] : ''; },
                display: el => txt((el.querySelector && el.querySelector('.display-name__html')) || el)
            },
            {
                host: /(^|\.)linkedin\.com$/,
                name: 'LinkedIn',
                row: 'a[href*="/in/"]',
                link: el => abs(el.getAttribute('href').split('?')[0]),
                handle: el => { const m = (el.getAttribute('href') || '').match(/\/in\/([^/?#]+)/); return m ? m[1] : ''; },
                display: el => clean(txt(el).split('\n')[0])
            },
            {
                host: /(^|\.)facebook\.com$/,
                name: 'Facebook',
                row: 'a[role="link"][href*="facebook.com/"], a[role="link"][href^="/"]',
                link: el => abs(el.getAttribute('href').split('?')[0]),
                handle: el => seg(el.getAttribute('href')).split('/')[0],
                display: el => txt(el)
            }
        ];

        const GENERIC = {
            name: 'Generic',
            row: 'a[href^="/"], a[href*="//"]',
            link: el => abs(el.getAttribute('href').split('?')[0]),
            handle: el => { const s = seg(el.getAttribute('href')).split('/'); return s[s.length - 1] || s[0] || ''; },
            display: el => txt(el)
        };

        const cfg = PLATFORMS.find(p => p.host.test(location.hostname)) || GENERIC;

        /* Paged lists: resume what earlier pages of this list collected in this tab (page 1 starts over) */
        const params = new URLSearchParams(location.search);
        const KEY = 'followExtract:' + location.host + location.pathname + '?tab=' + (params.get('tab') || '');
        let saved = null;
        if (cfg.paged) {
            if (+(params.get('page') || 1) > 1) { try { saved = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; } }
            else sessionStorage.removeItem(KEY);
        }
        let TARGET = saved && saved.target;
        if (!TARGET) {
            const ans = prompt('How many accounts to extract? (scrolls the open Followers/Following list)', '1000');
            if (ans === null) { return; }
            TARGET = parseInt(ans || '1000', 10);
            if (!isFinite(TARGET) || TARGET <= 0) { alert('Please enter a valid positive number of accounts to extract.'); return; }
        }

        const ctx = (location.pathname + ' ' + location.search + ' ' + txt(document.querySelector('div[role="dialog"] h1, div[role="dialog"] h2, div[role="dialog"] header'))).toLowerCase();
        const listType = /follower|abonn[eé]s/.test(ctx) ? 'followers' : /following|abonnement|connection|friend|ami/.test(ctx) ? 'following' : 'list';

        const status = document.createElement('div');
        status.style.cssText = 'position:fixed;z-index:2147483647;right:15px;bottom:15px;background:#111;color:#fff;padding:10px 12px;border-radius:8px;font:13px Arial;max-width:340px;box-shadow:0 4px 20px #0005';
        document.body.appendChild(status);
        const setStatus = t => { status.textContent = t; };

        const map = new Map();
        for (const r of (saved && saved.rows) || []) map.set(r.handle.toLowerCase(), r);
        const harvest = () => {
            const els = [...document.querySelectorAll(cfg.row)];
            for (const el of els) {
                let handle = '', url = '', display = '';
                try { handle = clean(cfg.handle(el)); url = cfg.link(el); display = clean(cfg.display(el)); } catch (e) { continue; }
                handle = handle.replace(/^@/, '');
                if (!handle || handle.length > 60 || RES.has(handle.toLowerCase())) continue;
                const key = handle.toLowerCase();
                const prev = map.get(key);
                if (!prev) { map.set(key, { handle, display_name: display, profile_url: url }); }
                else { if (!prev.display_name && display) prev.display_name = display; if (!prev.profile_url && url) prev.profile_url = url; }
            }
            return els;
        };

        const findScroller = () => {
            const dlg = document.querySelector('div[role="dialog"]');
            const scope = dlg || document;
            let best = null, bestScore = 0;
            for (const el of [...scope.querySelectorAll('div')]) {
                if (el.scrollHeight > el.clientHeight + 150 && el.clientHeight > 120) {
                    const score = el.querySelectorAll(cfg.row).length * 1000 + el.scrollHeight;
                    if (score > bestScore) { best = el; bestScore = score; }
                }
            }
            return best || document.scrollingElement || document.documentElement;
        };

        if (cfg === GENERIC && !confirm('No specific config for ' + location.hostname + '. Try generic profile-link harvesting on this page?')) { status.remove(); window.__followExtractRunning = false; return; }

        setStatus(cfg.name + ': starting…');
        let last = 0, stuck = 0;
        while (!cfg.paged && map.size < TARGET) {
            const els = harvest();
            setStatus(cfg.name + ' · ' + listType + ': ' + map.size + ' / ' + TARGET + (stuck ? ' (stuck ' + stuck + ')' : ''));
            if (map.size >= TARGET) break;
            if (map.size === last) stuck++; else { stuck = 0; last = map.size; }
            if (stuck >= 8) break;
            const sc = findScroller();
            sc.scrollTop = sc.scrollHeight;
            sc.dispatchEvent(new Event('scroll', { bubbles: true }));
            if (els.length) { try { els[els.length - 1].scrollIntoView({ block: 'end' }); } catch (e) {} }
            window.scrollBy(0, 1400);
            await sleep(WAIT);
        }
        await sleep(600);
        harvest();
        status.remove();

        if (cfg.paged) {
            const nx = cfg.next();
            if (map.size < TARGET && nx) {
                sessionStorage.setItem(KEY, JSON.stringify({ target: TARGET, rows: [...map.values()] }));
                if (confirm(map.size + ' / ' + TARGET + ' accounts collected so far. Open the next page? Run the bookmarklet again there to continue.\n\nCancel = download the report now.')) { location.href = nx.href; return; }
            }
            sessionStorage.removeItem(KEY);
        }

        const rows = [...map.values()].slice(0, TARGET);
        if (!rows.length) { alert('No accounts found. Open the Followers/Following list (or its dialog) first, then run the bookmarklet again.'); window.__followExtractRunning = false; return; }

        const slug = cfg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const date = new Date().toISOString().slice(0, 10);
        const dataJson = JSON.stringify(rows).replace(/</g, '\\u003c');
        const rowsHtml = rows.map((r, i) => { const su = safeUrl(r.profile_url); return '<tr data-h="' + esc(r.handle.toLowerCase()) + '" data-n="' + esc((r.display_name || '').toLowerCase()) + '"><td>' + (i + 1) + '</td><td>' + (su ? '<a href="' + esc(su) + '" target="_blank" rel="noreferrer">' + esc(r.handle) + '</a>' : esc(r.handle)) + '</td><td>' + esc(r.display_name) + '</td><td>' + (su ? '<a href="' + esc(su) + '" target="_blank" rel="noreferrer">' + esc(su) + '</a>' : esc(r.profile_url || '')) + '</td></tr>'; }).join('');
        const style = 'body{font-family:Arial,sans-serif;margin:20px;color:#111}h1{margin:0 0 4px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border:1px solid #ddd;padding:7px 9px;vertical-align:top;text-align:left}th{background:#f5f5f5;position:sticky;top:0;cursor:default}td{max-width:520px;word-break:break-word}a{color:#0645ad;text-decoration:none}a:hover{text-decoration:underline}.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;position:sticky;top:0;background:#fff;padding:12px 0;z-index:10;border-bottom:1px solid #eee}.bar input,.bar select,.bar button{font-size:14px;padding:8px;border:1px solid #ccc;border-radius:6px;background:#fff;cursor:pointer}.bar input{width:260px;cursor:text}.bar button:hover{background:#f0f0f0}#count{color:#555}';
        const repScript = 'var DATA=' + dataJson + ';'
            + 'var tb=document.querySelector("#t tbody"),q=document.querySelector("#q"),s=document.querySelector("#sort"),c=document.querySelector("#count");'
            + 'function toast(m){c.textContent=m;}'
            + 'function dl(name,text,type){var b=new Blob([text],{type:type});var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=name;a.click();URL.revokeObjectURL(a.href);}'
            + 'function copy(t){if(navigator.clipboard){navigator.clipboard.writeText(t).then(function(){toast("Copied "+t.split("\\n").length+" lines to clipboard");},function(){toast("Copy failed");});}else{toast("Clipboard unavailable");}}'
            + 'function csv(){var head=["handle","display_name","profile_url"];var lines=[head].concat(DATA.map(function(d){return [d.handle,d.display_name,d.profile_url];}));return lines.map(function(r){return r.map(function(v){v=(v==null?"":String(v));return \'"\'+v.replace(/"/g,\'""\')+\'"\';}).join(",");}).join("\\n");}'
            + 'function apply(){var rows=[].slice.call(tb.querySelectorAll("tr"));var qq=(q.value||"").toLowerCase().trim();var mode=s.value;rows.sort(function(a,b){if(mode==="h_desc")return b.dataset.h.localeCompare(a.dataset.h);if(mode==="n_asc")return a.dataset.n.localeCompare(b.dataset.n);if(mode==="n_desc")return b.dataset.n.localeCompare(a.dataset.n);return a.dataset.h.localeCompare(b.dataset.h);});var vis=0;rows.forEach(function(r){var show=!qq||r.dataset.h.indexOf(qq)>=0||r.dataset.n.indexOf(qq)>=0;r.style.display=show?"":"none";if(show)vis++;tb.appendChild(r);});c.textContent=vis+" / "+DATA.length+" visible";}'
            + 'q.addEventListener("input",apply);s.addEventListener("change",apply);'
            + 'document.querySelector("#cHandles").addEventListener("click",function(){copy(DATA.map(function(d){return d.handle;}).join("\\n"));});'
            + 'document.querySelector("#cJson").addEventListener("click",function(){copy(JSON.stringify(DATA,null,2));});'
            + 'document.querySelector("#dCsv").addEventListener("click",function(){dl("' + slug + '_' + listType + '_' + date + '.csv",csv(),"text/csv;charset=utf-8");});'
            + 'document.querySelector("#dJson").addEventListener("click",function(){dl("' + slug + '_' + listType + '_' + date + '.json",JSON.stringify(DATA,null,2),"application/json;charset=utf-8");});'
            + 'apply();';
        const doc = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(cfg.name + ' ' + listType) + '</title><style>' + style + '</style></head><body>'
            + '<h1>' + esc(cfg.name) + ' — ' + esc(listType) + '</h1>'
            + '<p>Extracted ' + rows.length + ' accounts from ' + (safeUrl(location.href) ? '<a href="' + esc(safeUrl(location.href)) + '" target="_blank" rel="noreferrer">' + esc(location.href) + '</a>' : esc(location.href)) + ' on ' + esc(date) + '. 100% client-side, no external calls.</p>'
            + '<div class="bar"><input id="q" placeholder="Filter handle / name…" autocomplete="off"><select id="sort"><option value="h_asc">Handle A → Z</option><option value="h_desc">Handle Z → A</option><option value="n_asc">Name A → Z</option><option value="n_desc">Name Z → A</option></select><button id="cHandles">Copy handles</button><button id="cJson">Copy JSON</button><button id="dCsv">Download CSV</button><button id="dJson">Download JSON</button><span id="count"></span></div>'
            + '<table id="t"><thead><tr><th>#</th><th>handle</th><th>display_name</th><th>profile_url</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>'
            + '<scr' + 'ipt>' + repScript + '<\/scr' + 'ipt></body></html>';

        const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = slug + '_' + listType + '_' + rows.length + '_' + date + '.html';
        a.click();
        URL.revokeObjectURL(a.href);
        alert(rows.length + ' accounts extracted from ' + cfg.name + ' (' + listType + '). Report downloaded.');
    } catch (e) {
        alert('Follower/Following extractor error: ' + (e && e.message ? e.message : e));
    } finally {
        window.__followExtractRunning = false;
    }
})();

/*
BOOKMARKLET CODE (copy this entire line for bookmark URL):
javascript:(async()=>{if(window.__followExtractRunning)alert("Follower/Following extractor is already running on this page.");else{window.__followExtractRunning=!0;try{const e=900,t=e=>(e||"").replace(/\s+/g," ").trim(),o=e=>t(e&&(e.innerText||e.textContent)||""),n=e=>String(null==e?"":e).replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[e])),r=e=>{try{return new URL(e,location.href).href}catch(t){return e||""}},a=e=>/^https?:\/\//i.test(e||"")?e:"",l=e=>new Promise(t=>setTimeout(t,e)),i=e=>(e||"").split("?")[0].split("#")[0].replace(/^https?:\/\/[^/]+/,"").replace(/^\//,"").replace(/\/$/,""),s=new Set(["","home","explore","notifications","messages","i","settings","search","hashtag","compose","about","tos","privacy","p","reel","reels","stories","story","direct","accounts","tv","login","signup","help","session","sessions","share","intent","pub","company","feed","groups","events","watch","marketplace","profile.php","l.php","legal","policies","policy","terms","cookies","video","videos","photo","photos","people","pages","permalink.php","friends","find-friends","saved","bookmarks","gaming","jobs","notes","live","ads","business","shop","offers","games","ajax","api","dialog","oauth","help_center","privacy_center","language","story.php","photo.php","video.php","media_set","albums","posts","comments"]),c=[{host:/(^|\.)x\.com$|(^|\.)twitter\.com$/,name:"Twitter / X",row:'[data-testid="UserCell"]',link:e=>{const t=e.querySelector('a[role="link"][href^="/"]');return t?r(t.getAttribute("href").split("?")[0]):""},handle:e=>{const t=[...e.querySelectorAll("span")].map(o).find(e=>/^@[A-Za-z0-9_]{1,15}$/.test(e));if(t)return t.slice(1);const n=e.querySelector('a[role="link"][href^="/"]');return n?i(n.getAttribute("href")).split("/")[0]:""},display:e=>[...e.querySelectorAll("span")].map(o).find(e=>e&&!/^@/.test(e)&&"·"!==e&&!/^follows\s/i.test(e)&&!/@/.test(e))||""},{host:/(^|\.)instagram\.com$/,name:"Instagram",row:'div[role="dialog"] a[href^="/"]',link:e=>r(e.getAttribute("href").split("?")[0]),handle:e=>i(e.getAttribute("href")).split("/")[0],display:e=>{const t=e.closest("li")||e.parentElement&&e.parentElement.parentElement||e,n=i(e.getAttribute("href")).split("/")[0].toLowerCase();return[...t.querySelectorAll("span")].map(o).filter(Boolean).find(e=>e&&e.toLowerCase()!==n&&!/^@/.test(e))||""}},{host:/(^|\.)tiktok\.com$/,name:"TikTok",row:'div[role="dialog"] a[href*="/@"]',link:e=>r(e.getAttribute("href").split("?")[0]),handle:e=>{const t=(e.getAttribute("href")||"").match(/\/@([^/?#]+)/);return t?t[1]:""},display:e=>{const t=e.closest("li")||e.parentElement||e,n=(e.getAttribute("href")||"").match(/\/@([^/?#]+)/),r=n?n[1].toLowerCase():"";return[...t.querySelectorAll("span,p,h3,h4")].map(o).find(e=>e&&e.toLowerCase()!==r&&!/^@/.test(e))||""}},{host:/(^|\.)github\.com$/,name:"GitHub",row:'a[data-hovercard-type="user"]:not(.user-mention)',link:e=>r(e.getAttribute("href")),handle:e=>i(e.getAttribute("href")).split("/")[0],display:e=>o(e.querySelector(".Link--primary")),paged:!0,next:()=>[...document.querySelectorAll("a")].find(e=>/^next$/i.test(o(e))&&/[?&]page=\d+/.test(e.href))},{host:/(^|\.)mas\.to$|(^|\.)fosstodon\.org$|(^|\.)mastodon\./,name:"Mastodon",row:'[role="feed"] article a[href*="/@"]:not(.mention), .account a[href*="/@"]:not(.mention)',link:e=>r(e.getAttribute("href")||""),handle:e=>{const t=e.querySelector&&e.querySelector(".username");if(t)return o(t).replace(/^@/,"");const n=(e.getAttribute("href")||"").match(/\/@([^/?#]+)/);return n?n[1]:""},display:e=>o(e.querySelector&&e.querySelector(".display-name__html")||e)},{host:/(^|\.)linkedin\.com$/,name:"LinkedIn",row:'a[href*="/in/"]',link:e=>r(e.getAttribute("href").split("?")[0]),handle:e=>{const t=(e.getAttribute("href")||"").match(/\/in\/([^/?#]+)/);return t?t[1]:""},display:e=>t(o(e).split("\n")[0])},{host:/(^|\.)facebook\.com$/,name:"Facebook",row:'a[role="link"][href*="facebook.com/"], a[role="link"][href^="/"]',link:e=>r(e.getAttribute("href").split("?")[0]),handle:e=>i(e.getAttribute("href")).split("/")[0],display:e=>o(e)}],d={name:"Generic",row:'a[href^="/"], a[href*="//"]',link:e=>r(e.getAttribute("href").split("?")[0]),handle:e=>{const t=i(e.getAttribute("href")).split("/");return t[t.length-1]||t[0]||""},display:e=>o(e)},p=c.find(e=>e.host.test(location.hostname))||d,u=new URLSearchParams(location.search),h="followExtract:"+location.host+location.pathname+"?tab="+(u.get("tab")||"");let f=null;if(p.paged)if(+(u.get("page")||1)>1)try{f=JSON.parse(sessionStorage.getItem(h)||"null")}catch(e){f=null}else sessionStorage.removeItem(h);let m=f&&f.target;if(!m){const e=prompt("How many accounts to extract? (scrolls the open Followers/Following list)","1000");if(null===e)return;if(m=parseInt(e||"1000",10),!isFinite(m)||m<=0)return void alert("Please enter a valid positive number of accounts to extract.")}const g=(location.pathname+" "+location.search+" "+o(document.querySelector('div[role="dialog"] h1, div[role="dialog"] h2, div[role="dialog"] header'))).toLowerCase(),b=/follower|abonn[eé]s/.test(g)?"followers":/following|abonnement|connection|friend|ami/.test(g)?"following":"list",y=document.createElement("div");y.style.cssText="position:fixed;z-index:2147483647;right:15px;bottom:15px;background:#111;color:#fff;padding:10px 12px;border-radius:8px;font:13px Arial;max-width:340px;box-shadow:0 4px 20px #0005",document.body.appendChild(y);const w=e=>{y.textContent=e},v=new Map;for(const e of f&&f.rows||[])v.set(e.handle.toLowerCase(),e);const x=()=>{const e=[...document.querySelectorAll(p.row)];for(const o of e){let e="",n="",r="";try{e=t(p.handle(o)),n=p.link(o),r=t(p.display(o))}catch(e){continue}if(e=e.replace(/^@/,""),!e||e.length>60||s.has(e.toLowerCase()))continue;const a=e.toLowerCase(),l=v.get(a);l?(!l.display_name&&r&&(l.display_name=r),!l.profile_url&&n&&(l.profile_url=n)):v.set(a,{handle:e,display_name:r,profile_url:n})}return e},k=()=>{const e=document.querySelector('div[role="dialog"]')||document;let t=null,o=0;for(const n of[...e.querySelectorAll("div")])if(n.scrollHeight>n.clientHeight+150&&n.clientHeight>120){const e=1e3*n.querySelectorAll(p.row).length+n.scrollHeight;e>o&&(t=n,o=e)}return t||document.scrollingElement||document.documentElement};if(p===d&&!confirm("No specific config for "+location.hostname+". Try generic profile-link harvesting on this page?"))return y.remove(),void(window.__followExtractRunning=!1);w(p.name+": starting…");let _=0,A=0;for(;!p.paged&&v.size<m;){const t=x();if(w(p.name+" · "+b+": "+v.size+" / "+m+(A?" (stuck "+A+")":"")),v.size>=m)break;if(v.size===_?A++:(A=0,_=v.size),A>=8)break;const o=k();if(o.scrollTop=o.scrollHeight,o.dispatchEvent(new Event("scroll",{bubbles:!0})),t.length)try{t[t.length-1].scrollIntoView({block:"end"})}catch(e){}window.scrollBy(0,1400),await l(e)}if(await l(600),x(),y.remove(),p.paged){const e=p.next();if(v.size<m&&e&&(sessionStorage.setItem(h,JSON.stringify({target:m,rows:[...v.values()]})),confirm(v.size+" / "+m+" accounts collected so far. Open the next page? Run the bookmarklet again there to continue.\n\nCancel = download the report now.")))return void(location.href=e.href);sessionStorage.removeItem(h)}const S=[...v.values()].slice(0,m);if(!S.length)return alert("No accounts found. Open the Followers/Following list (or its dialog) first, then run the bookmarklet again."),void(window.__followExtractRunning=!1);const q=p.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),C=(new Date).toISOString().slice(0,10),L=JSON.stringify(S).replace(/</g,"\\u003c"),E=S.map((e,t)=>{const o=a(e.profile_url);return'<tr data-h="'+n(e.handle.toLowerCase())+'" data-n="'+n((e.display_name||"").toLowerCase())+'"><td>'+(t+1)+"</td><td>"+(o?'<a href="'+n(o)+'" target="_blank" rel="noreferrer">'+n(e.handle)+"</a>":n(e.handle))+"</td><td>"+n(e.display_name)+"</td><td>"+(o?'<a href="'+n(o)+'" target="_blank" rel="noreferrer">'+n(o)+"</a>":n(e.profile_url||""))+"</td></tr>"}).join(""),R="body{font-family:Arial,sans-serif;margin:20px;color:#111}h1{margin:0 0 4px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border:1px solid #ddd;padding:7px 9px;vertical-align:top;text-align:left}th{background:#f5f5f5;position:sticky;top:0;cursor:default}td{max-width:520px;word-break:break-word}a{color:#0645ad;text-decoration:none}a:hover{text-decoration:underline}.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;position:sticky;top:0;background:#fff;padding:12px 0;z-index:10;border-bottom:1px solid #eee}.bar input,.bar select,.bar button{font-size:14px;padding:8px;border:1px solid #ccc;border-radius:6px;background:#fff;cursor:pointer}.bar input{width:260px;cursor:text}.bar button:hover{background:#f0f0f0}#count{color:#555}",O="var DATA="+L+';var tb=document.querySelector("#t tbody"),q=document.querySelector("#q"),s=document.querySelector("#sort"),c=document.querySelector("#count");function toast(m){c.textContent=m;}function dl(name,text,type){var b=new Blob([text],{type:type});var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=name;a.click();URL.revokeObjectURL(a.href);}function copy(t){if(navigator.clipboard){navigator.clipboard.writeText(t).then(function(){toast("Copied "+t.split("\\n").length+" lines to clipboard");},function(){toast("Copy failed");});}else{toast("Clipboard unavailable");}}function csv(){var head=["handle","display_name","profile_url"];var lines=[head].concat(DATA.map(function(d){return [d.handle,d.display_name,d.profile_url];}));return lines.map(function(r){return r.map(function(v){v=(v==null?"":String(v));return \'"\'+v.replace(/"/g,\'""\')+\'"\';}).join(",");}).join("\\n");}function apply(){var rows=[].slice.call(tb.querySelectorAll("tr"));var qq=(q.value||"").toLowerCase().trim();var mode=s.value;rows.sort(function(a,b){if(mode==="h_desc")return b.dataset.h.localeCompare(a.dataset.h);if(mode==="n_asc")return a.dataset.n.localeCompare(b.dataset.n);if(mode==="n_desc")return b.dataset.n.localeCompare(a.dataset.n);return a.dataset.h.localeCompare(b.dataset.h);});var vis=0;rows.forEach(function(r){var show=!qq||r.dataset.h.indexOf(qq)>=0||r.dataset.n.indexOf(qq)>=0;r.style.display=show?"":"none";if(show)vis++;tb.appendChild(r);});c.textContent=vis+" / "+DATA.length+" visible";}q.addEventListener("input",apply);s.addEventListener("change",apply);document.querySelector("#cHandles").addEventListener("click",function(){copy(DATA.map(function(d){return d.handle;}).join("\\n"));});document.querySelector("#cJson").addEventListener("click",function(){copy(JSON.stringify(DATA,null,2));});document.querySelector("#dCsv").addEventListener("click",function(){dl("'+q+"_"+b+"_"+C+'.csv",csv(),"text/csv;charset=utf-8");});document.querySelector("#dJson").addEventListener("click",function(){dl("'+q+"_"+b+"_"+C+'.json",JSON.stringify(DATA,null,2),"application/json;charset=utf-8");});apply();',T='<!doctype html><html><head><meta charset="utf-8"><title>'+n(p.name+" "+b)+"</title><style>"+R+"</style></head><body><h1>"+n(p.name)+" — "+n(b)+"</h1><p>Extracted "+S.length+" accounts from "+(a(location.href)?'<a href="'+n(a(location.href))+'" target="_blank" rel="noreferrer">'+n(location.href)+"</a>":n(location.href))+" on "+n(C)+'. 100% client-side, no external calls.</p><div class="bar"><input id="q" placeholder="Filter handle / name…" autocomplete="off"><select id="sort"><option value="h_asc">Handle A → Z</option><option value="h_desc">Handle Z → A</option><option value="n_asc">Name A → Z</option><option value="n_desc">Name Z → A</option></select><button id="cHandles">Copy handles</button><button id="cJson">Copy JSON</button><button id="dCsv">Download CSV</button><button id="dJson">Download JSON</button><span id="count"></span></div><table id="t"><thead><tr><th>#</th><th>handle</th><th>display_name</th><th>profile_url</th></tr></thead><tbody>'+E+"</tbody></table><script>"+O+"<\/script></body></html>",z=new Blob([T],{type:"text/html;charset=utf-8"}),$=document.createElement("a");$.href=URL.createObjectURL(z),$.download=q+"_"+b+"_"+S.length+"_"+C+".html",$.click(),URL.revokeObjectURL($.href),alert(S.length+" accounts extracted from "+p.name+" ("+b+"). Report downloaded.")}catch(e){alert("Follower/Following extractor error: "+(e&&e.message?e.message:e))}finally{window.__followExtractRunning=!1}}})();
*/
