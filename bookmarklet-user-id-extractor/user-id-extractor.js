/*!
 * Bookmarklet: User ID Extractor
 * Description: Pulls the hidden numeric ID / DID and profile facts (display name, avatar, creation date, followers) out of a social profile page you have open, for Facebook, Instagram, X/Twitter, Bluesky, Threads, TikTok, Snapchat, VK, Telegram and SoundCloud. Shows a copyable report.
 * Version: 1.1.0
 * Author: gl0bal01
 * Tags: osint, social-media, user-id, did, profile, dom
 * Compatibility: all-browsers
 * Last Updated: 2026-12-18
 *
 * Supported platforms and data sources:
 * - Facebook   — "userID" and profile name embedded in the page HTML
 * - Instagram  — meta description (name/handle), profilePage_<id> in page HTML,
 *                og:image avatar
 * - X / Twitter — the profile's JSON-LD block (id, name, handle, creation date)
 * - Bluesky    — DID (did:plc:…) and profile JSON-LD in the server-rendered
 *                page (re-fetches the current URL same-origin if the SPA
 *                didn't include it)
 * - Threads    — user object buried in data-sjs JSON blocks (deep search)
 *                with a regex fallback on the raw page source
 * - TikTok     — __UNIVERSAL_DATA_FOR_REHYDRATION__ state (profile page or
 *                video page author)
 * - Snapchat   — schema.org ProfilePage JSON-LD (name, username, followers,
 *                profile dateCreated/dateModified)
 * - VK         — users.get response embedded in page scripts (id, name,
 *                birth date, sex, last seen)
 * - Telegram   — t.me public page fields (title, description, subscribers)
 * - SoundCloud — __sc_hydration user object
 *
 * How it works:
 * - Detects the platform from the hostname and runs its extractor
 * - Shows a modal with all recovered fields; numeric IDs, profile URLs and
 *                creation dates are surfaced explicitly
 * - Copy ID / Copy JSON buttons; close with × or Escape
 * - Running it again closes the modal (toggle behaviour)
 *
 * Privacy: reads only the page you already have open. The single network call
 * it can make is a same-origin re-fetch of the current Bluesky profile URL
 * (bsky.app itself) when the SPA view lacks the server-rendered DID — same
 * exception class as the Website Recon Scanner. No third-party calls ever.
 *
 * Limitations:
 * - Relies on each site's current markup/embedded state; may break when a
 *   site changes it
 * - Some fields depend on privacy settings (e.g. Snapchat requires a public
 *   profile; Telegram shows only what t.me renders publicly)
 *
 * Usage:
 * 1. Open the profile page of the target account on a supported site
 * 2. Click the bookmarklet; a report modal appears
 * 3. Use Copy ID / Copy JSON, then close with × or Escape
 */

javascript:(async () => {
    const MODAL_ID = '__userIdModal';
    const existing = document.getElementById(MODAL_ID);
    if (existing) { existing.remove(); return; }
    if (window.__userIdRunning) { alert('User ID extractor is already running on this page.'); return; }
    window.__userIdRunning = true;
    try {
        const pad2 = n => String(n).padStart(2, '0');
        const clean = s => (s || '').replace(/\s+/g, ' ').trim();
        const fmtTs = ms => {
            const d = new Date(ms);
            if (!isFinite(d.getTime())) return '';
            return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + ' UTC';
        };
        const fmtIso = iso => {
            const d = Date.parse(iso);
            return isFinite(d) ? iso + ' (' + fmtTs(d) + ')' : (iso || '');
        };
        const pathSeg = i => location.pathname.split('/').filter(Boolean)[i] || '';
        const str = x => (x == null ? '' : String(x)).trim();

        /* Every extractor returns { platform, id, avatar, rows:[[label, value, href?]] } or null */
        const EXTRACTORS = [
            {
                host: /(^|\.)facebook\.com$/, platform: 'Facebook',
                run: () => {
                    const html = document.documentElement.outerHTML;
                    const id = (html.match(/"userID":"(\d+)"/) || [])[1] || '';
                    const name = (html.match(/__isProfile":"User","name":"([^"]+)"/) || [])[1] || '';
                    const seg = pathSeg(0);
                    const vanity = seg && !/^(profile\.php|people|pages|groups|friends|watch|reel|share|story\.php)$/i.test(seg) ? seg : '';
                    if (!id && !name && !vanity) return null;
                    return {
                        id: id || vanity, avatar: '',
                        rows: [
                            ['Username', vanity || '—'],
                            ['Display name', name || '—'],
                            ['User ID', id || '—'],
                            ['Account URL', vanity ? 'https://www.facebook.com/' + vanity : location.href.split('?')[0], 'https://www.facebook.com/' + (vanity || 'profile.php?id=' + id)],
                            ['ID URL', id ? 'https://www.facebook.com/profile.php?id=' + id : '—', id ? 'https://www.facebook.com/profile.php?id=' + id : '']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)instagram\.com$/, platform: 'Instagram',
                run: () => {
                    const html = document.documentElement.innerHTML;
                    let username = '', display = '';
                    const meta = document.querySelector('meta[name="description"]');
                    const content = meta ? meta.getAttribute('content') || '' : '';
                    const dm = content.match(/ - (.*?) on Instagram:/);
                    if (dm) {
                        const nm = dm[1].match(/(.*?) ?\(?@([\w.]+)\)?$/);
                        if (nm) { display = clean(nm[1]); username = nm[2]; }
                    }
                    /* Logged out, Instagram redirects to /accounts/login: no profile to read */
                    if (!username && !/^(accounts|explore|p|reel|reels|stories|direct)$/.test(pathSeg(0))) username = pathSeg(0);
                    const id = (html.match(/profilePage_(\d+)"/) || [])[1] || '';
                    const og = document.querySelector('meta[property="og:image"]');
                    const avatar = og ? og.getAttribute('content') || '' : '';
                    if (!id && !username) return null;
                    return {
                        id: id || username, avatar: avatar,
                        rows: [
                            ['Username', username ? '@' + username : '—'],
                            ['Display name', display || '—'],
                            ['User ID', id || '—'],
                            ['Account URL', username ? 'https://www.instagram.com/' + username + '/' : location.href.split('?')[0], username ? 'https://www.instagram.com/' + username + '/' : ''],
                            ['ID URL', id ? 'https://www.instagram.com/uid/' + id : '—', id ? 'https://www.instagram.com/uid/' + id : '']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)x\.com$|(^|\.)twitter\.com$/, platform: 'X / Twitter',
                run: () => {
                    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
                        try {
                            const ld = JSON.parse(s.textContent || '{}');
                            const person = ld && ld['@type'] === 'ProfilePage' ? ld.mainEntity : null;
                            if (!person) continue;
                            const username = str(person.additionalName) || pathSeg(0);
                            const id = str(person.identifier);
                            const created = str(ld.dateCreated);
                            const loc = person.homeLocation ? str(person.homeLocation.name) : '';
                            let followers = '';
                            for (const st of (person.interactionStatistic || [])) {
                                if (/follower/i.test(st.name || '')) followers = String(st.userInteractionCount || '');
                            }
                            return {
                                id: id || username, avatar: str(person.image),
                                rows: [
                                    ['Username', username ? '@' + username : '—'],
                                    ['Display name', str(person.name) || '—'],
                                    ['Account ID', id || '—'],
                                    ['Account URL', 'https://x.com/' + username, 'https://x.com/' + username],
                                    ['ID URL', id ? 'https://x.com/i/user/' + id : '—', id ? 'https://x.com/i/user/' + id : ''],
                                    ['Created', created ? fmtIso(created) : '—'],
                                    ['Location', loc || '—'],
                                    ['Followers', followers || '—']
                                ]
                            };
                        } catch (e) { /* next script */ }
                    }
                    return null;
                }
            },
            {
                host: /(^|\.)bsky\.app$/, platform: 'Bluesky', async: true,
                run: async () => {
                    let html = document.documentElement.outerHTML;
                    let did = (html.match(/did:plc:([a-zA-Z0-9]+)/) || [])[1] || '';
                    if (!did) {
                        /* SPA view without the server-rendered DID: re-fetch current URL (same-origin) */
                        const resp = await fetch(location.href, { credentials: 'omit' });
                        html = await resp.text();
                        did = (html.match(/did:plc:([a-zA-Z0-9]+)/) || [])[1] || '';
                    }
                    if (!did) return null;
                    let handle = '', display = '', created = '', avatar = '';
                    const lm = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
                    if (lm) {
                        try {
                            const ld = JSON.parse(lm[1]);
                            const p = ld.mainEntity || {};
                            display = str(p.name);
                            handle = str(p.alternateName).replace(/^@/, '');
                            avatar = str(p.image);
                            created = str(ld.dateCreated);
                        } catch (e) { /* keep defaults */ }
                    }
                    if (!handle) {
                        const seg = pathSeg(1);
                        if (pathSeg(0) === 'profile' && seg) handle = seg.replace(/^@/, '');
                    }
                    const full = 'did:plc:' + did;
                    return {
                        id: full, avatar: avatar,
                        rows: [
                            ['Handle', handle ? '@' + handle : '—'],
                            ['Display name', display || '—'],
                            ['DID', full],
                            ['Account URL', handle ? 'https://bsky.app/profile/' + handle : location.href.split('?')[0], handle ? 'https://bsky.app/profile/' + handle : ''],
                            ['DID URL', 'https://bsky.app/profile/' + full, 'https://bsky.app/profile/' + full],
                            ['Created', created ? fmtIso(created) : '—']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)threads\.net$|(^|\.)threads\.com$/, platform: 'Threads',
                run: () => {
                    let u = null;
                    const deepFind = (obj, depth) => {
                        if (u || depth > 40 || !obj || typeof obj !== 'object') return;
                        if (!Array.isArray(obj) && obj.username && obj.profile_pic_url && ('pk' in obj)) { u = obj; return; }
                        if (Array.isArray(obj)) { for (const v of obj) deepFind(v, depth + 1); return; }
                        for (const k in obj) { if (Object.prototype.hasOwnProperty.call(obj, k)) deepFind(obj[k], depth + 1); }
                    };
                    for (const s of document.querySelectorAll('script[type="application/json"][data-sjs]')) {
                        try { deepFind(JSON.parse(s.textContent), 0); } catch (e) { /* next */ }
                        if (u) break;
                    }
                    if (!u) {
                        /* regex fallback on raw page source */
                        const src = document.documentElement.innerHTML;
                        const pick = re => (src.match(re) || [])[1] || '';
                        const pk = pick(/"pk":"(\d+)"/);
                        const un = pick(/"username":"([^"]+)"/);
                        if (!pk && !un) return null;
                        u = { username: un, full_name: pick(/"full_name":"([^"]+)"/), pk: pk, biography: pick(/"biography":"([^"]+)"/) };
                    }
                    const id = str(u.pk || u.id);
                    const un = str(u.username) || pathSeg(0).replace(/^@/, '');
                    return {
                        id: id || un, avatar: str(u.profile_pic_url),
                        rows: [
                            ['Username', un ? '@' + un : '—'],
                            ['Display name', str(u.full_name) || '—'],
                            ['Account ID', id || '—'],
                            ['Account URL', un ? 'https://www.threads.net/@' + un : location.href.split('?')[0], un ? 'https://www.threads.net/@' + un : ''],
                            ['Followers', u.follower_count != null ? String(u.follower_count) : '—'],
                            ['Bio', str(u.biography) || '—']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)tiktok\.com$/, platform: 'TikTok',
                run: () => {
                    const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
                    if (!el) return null;
                    let scope = null;
                    try { scope = JSON.parse(el.textContent).__DEFAULT_SCOPE__; } catch (e) { return null; }
                    const detail = scope && (scope['webapp.user-detail'] || scope['webapp.video-detail']);
                    const info = detail && detail.userInfo;
                    const user = info && info.user;
                    const author = detail && detail.itemInfo && detail.itemInfo.itemStruct && detail.itemInfo.itemStruct.author;
                    const u = user && user.id ? user : author;
                    if (!u) return null;
                    const stats = (info && info.stats) || {};
                    const un = str(u.uniqueId);
                    return {
                        id: str(u.id) || un, avatar: str(u.avatarLarger || u.avatarMedium || u.avatarThumb),
                        rows: [
                            ['Username', un ? '@' + un : '—'],
                            ['Display name', str(u.nickname) || '—'],
                            ['User ID', str(u.id) || '—'],
                            ['Account URL', un ? 'https://www.tiktok.com/@' + un : location.href.split('?')[0], un ? 'https://www.tiktok.com/@' + un : ''],
                            ['Created', u.createTime ? fmtTs(u.createTime * 1000) : '—'],
                            ['Bio', str(u.signature) || '—'],
                            ['Followers', stats.followerCount != null ? String(stats.followerCount) : '—'],
                            ['Likes', stats.heartCount != null ? String(stats.heartCount) : '—']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)snapchat\.com$/, platform: 'Snapchat',
                run: () => {
                    /* Public profiles carry a schema.org ProfilePage JSON-LD block */
                    let page = null;
                    for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
                        try { const j = JSON.parse(sc.textContent); if (j && j['@type'] === 'ProfilePage' && j.mainEntity) { page = j; break; } } catch (e) { /* skip */ }
                    }
                    if (!page) return null;
                    const p = page.mainEntity;
                    const un = str(p.identifier && p.identifier.value) || str(p.alternateName) || pathSeg(0).replace(/^@/, '');
                    let followers = '';
                    for (const st of [].concat(p.interactionStatistic || [])) {
                        if (st && st.interactionType && /Follow/i.test(st.interactionType['@type'] || '')) followers = String(st.userInteractionCount);
                    }
                    return {
                        id: un, avatar: str(p.image),
                        rows: [
                            ['Username', un ? '@' + un : '—'],
                            ['Display name', str(p.name) || '—'],
                            ['Followers', followers || '—'],
                            ['Profile created', str(page.dateCreated) ? fmtIso(str(page.dateCreated)) : '—'],
                            ['Profile modified', str(page.dateModified) ? fmtIso(str(page.dateModified)) : '—'],
                            ['Account URL', un ? 'https://www.snapchat.com/@' + un : location.href.split('?')[0], un ? 'https://www.snapchat.com/@' + un : '']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)vk\.(com|ru)$/, platform: 'VK',
                run: () => {
                    let u = null;
                    for (const s of document.querySelectorAll('script')) {
                        const c = s.textContent || '';
                        if (c.indexOf('users.get') === -1 || c.indexOf('last_seen') === -1) continue;
                        let m = c.match(/"method":"users\.get"[^}]*"response":\[(\{[^}]*"last_seen"[^}]*\})\]/);
                        if (!m) {
                            const alt = c.match(/"method":"users\.get"[\s\S]*?"response":\[(\{[\s\S]*?\})\]/);
                            if (alt) {
                                let depth = 0, body = '';
                                for (const ch of alt[1]) {
                                    if (ch === '{') depth++;
                                    if (depth > 0) body += ch;
                                    if (ch === '}') { depth--; if (depth === 0) break; }
                                }
                                m = [null, body];
                            }
                        }
                        if (m) { try { u = JSON.parse(m[1]); break; } catch (e) { /* next */ } }
                    }
                    if (!u || !u.id) return null;
                    const un = str(u.domain || u.nickname);
                    const bdate = str(u.bdate);
                    const city = u.city && (u.city.title || u.city.name) ? str(u.city.title || u.city.name) : '';
                    return {
                        id: String(u.id), avatar: '',
                        rows: [
                            ['Username', un || '—'],
                            ['Display name', clean(str(u.first_name) + ' ' + str(u.last_name)) || '—'],
                            ['User ID', String(u.id)],
                            ['Account URL', 'https://vk.com/' + (un || 'id' + u.id), 'https://vk.com/' + (un || 'id' + u.id)],
                            ['Birth date', bdate || '—'],
                            ['Sex', u.sex === 1 ? 'Female' : u.sex === 2 ? 'Male' : '—'],
                            ['City', city || '—'],
                            ['Last seen', u.last_seen && u.last_seen.time ? fmtTs(u.last_seen.time * 1000) : '—']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)t\.me$|(^|\.)telegram\.me$/, platform: 'Telegram',
                run: () => {
                    const g = cls => { const el = document.getElementsByClassName(cls)[0]; return el ? clean(el.innerText || el.textContent) : ''; };
                    const title = g('tgme_page_title');
                    const desc = g('tgme_page_description');
                    const extra = g('tgme_page_extra');
                    const photo = document.getElementsByClassName('tgme_page_photo_image')[0];
                    const segs = location.pathname.split('/').filter(Boolean);
                    const un = (segs[0] === 's' ? segs[1] : segs[0]) || '';
                    if (!title && !desc && !un) return null;
                    return {
                        id: un, avatar: photo ? photo.src || '' : '',
                        rows: [
                            ['Username', un ? '@' + un : '—'],
                            ['Title', title || '—'],
                            ['Description', desc || '—'],
                            ['Subscribers', extra || '—'],
                            ['Account URL', un ? 'https://t.me/' + un : location.href.split('?')[0], un ? 'https://t.me/' + un : '']
                        ]
                    };
                }
            },
            {
                host: /(^|\.)soundcloud\.com$/, platform: 'SoundCloud',
                run: () => {
                    const hyd = window.__sc_hydration;
                    if (!Array.isArray(hyd)) return null;
                    let u = null;
                    for (const item of hyd) { if (item && item.hydratable === 'user' && item.data) { u = item.data; break; } }
                    if (!u) return null;
                    const un = str(u.username);
                    const loc = clean([str(u.city), str(u.country_code || u.country)].filter(Boolean).join(', '));
                    return {
                        id: String(u.id != null ? u.id : ''), avatar: str(u.avatar_url),
                        rows: [
                            ['Username', un || '—'],
                            ['Full name', str(u.full_name) || '—'],
                            ['User ID', u.id != null ? String(u.id) : '—'],
                            ['Account URL', str(u.permalink_url) || (un ? 'https://soundcloud.com/' + un : location.href.split('?')[0]), str(u.permalink_url) || ''],
                            ['Location', loc || '—'],
                            ['Created', u.created_at ? fmtIso(u.created_at) : '—']
                        ]
                    };
                }
            }
        ];

        const cfg = EXTRACTORS.find(p => p.host.test(location.hostname));
        if (!cfg) {
            alert('User ID Extractor: unsupported site. Use it on facebook.com, instagram.com, x.com, bsky.app, threads.net, tiktok.com, snapchat.com, vk.com / vk.ru, t.me or soundcloud.com.');
            return;
        }

        const result = cfg.async ? await cfg.run() : cfg.run();
        if (!result) {
            alert('User ID Extractor: could not find profile data for ' + cfg.platform + '. Make sure you are on the profile page of a (public) account and that it has fully loaded.');
            return;
        }

        /* ---- modal (DOM APIs only, CSP-safe) ---- */
        const modal = document.createElement('div');
        modal.id = MODAL_ID;
        modal.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;border:1px solid #444;border-radius:10px;max-width:92vw;width:min(560px,92vw);max-height:86vh;font:14px/1.5 Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.7);display:flex;flex-direction:column';

        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #333;flex-shrink:0';
        const htitle = document.createElement('div');
        htitle.style.cssText = 'font-weight:bold;color:#1c7ed6;flex:1';
        htitle.textContent = cfg.platform + ' — profile data';
        const x = document.createElement('button');
        x.textContent = '\u00d7';
        x.style.cssText = 'background:none;border:0;color:#fff;font-size:24px;cursor:pointer;line-height:1;padding:0 4px';
        head.appendChild(htitle); head.appendChild(x);
        modal.appendChild(head);

        const body = document.createElement('div');
        body.style.cssText = 'padding:14px 16px;overflow-y:auto';
        if (result.avatar && /^https?:\/\//.test(result.avatar)) {
            const img = document.createElement('img');
            img.src = result.avatar;
            img.referrerPolicy = 'no-referrer';
            img.style.cssText = 'width:64px;height:64px;border-radius:50%;object-fit:cover;margin-bottom:10px';
            img.onerror = () => img.remove();
            body.appendChild(img);
        }
        const fields = {};
        for (const row of result.rows) {
            fields[row[0]] = row[1];
            const r = document.createElement('div');
            r.style.cssText = 'padding:5px 0;border-bottom:1px solid #222;display:flex;gap:10px;align-items:baseline';
            const lab = document.createElement('span');
            lab.style.cssText = 'color:#999;min-width:120px;flex-shrink:0';
            lab.textContent = row[0];
            r.appendChild(lab);
            if (row[2] && /^https?:\/\//.test(row[2])) {
                const a = document.createElement('a');
                a.href = row[2];
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.style.cssText = 'color:#4dabf7;word-break:break-all;text-decoration:none';
                a.textContent = row[1];
                r.appendChild(a);
            } else {
                const val = document.createElement('span');
                val.style.cssText = 'color:#fff;font-family:"Courier New",monospace;word-break:break-word;white-space:pre-wrap';
                val.textContent = row[1];
                r.appendChild(val);
            }
            body.appendChild(r);
        }
        modal.appendChild(body);

        const copyText = (text, okMsg) => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(() => alert(okMsg), () => alert('Copy failed — clipboard blocked on this page.'));
            } else {
                alert('Clipboard unavailable on this page.');
            }
        };

        const foot = document.createElement('div');
        foot.style.cssText = 'display:flex;gap:10px;padding:12px 16px;border-top:1px solid #333;flex-shrink:0';
        const mkBtn = (label, fn) => {
            const b = document.createElement('button');
            b.textContent = label;
            b.style.cssText = 'background:#1c7ed6;color:#fff;border:0;border-radius:6px;padding:8px 16px;font:13px Arial;cursor:pointer';
            b.onclick = fn;
            foot.appendChild(b);
            return b;
        };
        const json = JSON.stringify({ platform: cfg.platform, page: location.href, extracted: new Date().toISOString(), fields: fields }, null, 2);
        mkBtn('Copy ID', () => copyText(String(result.id || ''), 'Copied ID: ' + (result.id || '')));
        mkBtn('Copy JSON', () => copyText(json, 'Copied JSON report'));
        modal.appendChild(foot);

        const onKey = e => { if (e.key === 'Escape') { close(); } };
        const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); };
        x.onclick = close;
        document.addEventListener('keydown', onKey);
        document.body.appendChild(modal);
    } catch (e) {
        alert('User ID Extractor error: ' + (e && e.message ? e.message : e));
    } finally {
        window.__userIdRunning = false;
    }
})();

/*
BOOKMARKLET CODE (copy this entire line for bookmark URL):
javascript:(async()=>{const t="__userIdModal",e=document.getElementById(t);if(e)e.remove();else if(window.__userIdRunning)alert("User ID extractor is already running on this page.");else{window.__userIdRunning=!0;try{const e=t=>String(t).padStart(2,"0"),o=t=>(t||"").replace(/\s+/g," ").trim(),n=t=>{const o=new Date(t);return isFinite(o.getTime())?o.getUTCFullYear()+"-"+e(o.getUTCMonth()+1)+"-"+e(o.getUTCDate())+" "+e(o.getUTCHours())+":"+e(o.getUTCMinutes())+":"+e(o.getUTCSeconds())+" UTC":""},r=t=>{const e=Date.parse(t);return isFinite(e)?t+" ("+n(e)+")":t||""},a=t=>location.pathname.split("/").filter(Boolean)[t]||"",i=t=>(null==t?"":String(t)).trim(),s=[{host:/(^|\.)facebook\.com$/,platform:"Facebook",run:()=>{const t=document.documentElement.outerHTML,e=(t.match(/"userID":"(\d+)"/)||[])[1]||"",o=(t.match(/__isProfile":"User","name":"([^"]+)"/)||[])[1]||"",n=a(0),r=n&&!/^(profile\.php|people|pages|groups|friends|watch|reel|share|story\.php)$/i.test(n)?n:"";return e||o||r?{id:e||r,avatar:"",rows:[["Username",r||"—"],["Display name",o||"—"],["User ID",e||"—"],["Account URL",r?"https://www.facebook.com/"+r:location.href.split("?")[0],"https://www.facebook.com/"+(r||"profile.php?id="+e)],["ID URL",e?"https://www.facebook.com/profile.php?id="+e:"—",e?"https://www.facebook.com/profile.php?id="+e:""]]}:null}},{host:/(^|\.)instagram\.com$/,platform:"Instagram",run:()=>{const t=document.documentElement.innerHTML;let e="",n="";const r=document.querySelector('meta[name="description"]'),i=(r&&r.getAttribute("content")||"").match(/ - (.*?) on Instagram:/);if(i){const t=i[1].match(/(.*?) ?\(?@([\w.]+)\)?$/);t&&(n=o(t[1]),e=t[2])}e||/^(accounts|explore|p|reel|reels|stories|direct)$/.test(a(0))||(e=a(0));const s=(t.match(/profilePage_(\d+)"/)||[])[1]||"",l=document.querySelector('meta[property="og:image"]'),c=l&&l.getAttribute("content")||"";return s||e?{id:s||e,avatar:c,rows:[["Username",e?"@"+e:"—"],["Display name",n||"—"],["User ID",s||"—"],["Account URL",e?"https://www.instagram.com/"+e+"/":location.href.split("?")[0],e?"https://www.instagram.com/"+e+"/":""],["ID URL",s?"https://www.instagram.com/uid/"+s:"—",s?"https://www.instagram.com/uid/"+s:""]]}:null}},{host:/(^|\.)x\.com$|(^|\.)twitter\.com$/,platform:"X / Twitter",run:()=>{for(const t of document.querySelectorAll('script[type="application/ld+json"]'))try{const e=JSON.parse(t.textContent||"{}"),o=e&&"ProfilePage"===e["@type"]?e.mainEntity:null;if(!o)continue;const n=i(o.additionalName)||a(0),s=i(o.identifier),l=i(e.dateCreated),c=o.homeLocation?i(o.homeLocation.name):"";let p="";for(const t of o.interactionStatistic||[])/follower/i.test(t.name||"")&&(p=String(t.userInteractionCount||""));return{id:s||n,avatar:i(o.image),rows:[["Username",n?"@"+n:"—"],["Display name",i(o.name)||"—"],["Account ID",s||"—"],["Account URL","https://x.com/"+n,"https://x.com/"+n],["ID URL",s?"https://x.com/i/user/"+s:"—",s?"https://x.com/i/user/"+s:""],["Created",l?r(l):"—"],["Location",c||"—"],["Followers",p||"—"]]}}catch(t){}return null}},{host:/(^|\.)bsky\.app$/,platform:"Bluesky",async:!0,run:async()=>{let t=document.documentElement.outerHTML,e=(t.match(/did:plc:([a-zA-Z0-9]+)/)||[])[1]||"";if(!e){const o=await fetch(location.href,{credentials:"omit"});t=await o.text(),e=(t.match(/did:plc:([a-zA-Z0-9]+)/)||[])[1]||""}if(!e)return null;let o="",n="",s="",l="";const c=t.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);if(c)try{const t=JSON.parse(c[1]),e=t.mainEntity||{};n=i(e.name),o=i(e.alternateName).replace(/^@/,""),l=i(e.image),s=i(t.dateCreated)}catch(t){}if(!o){const t=a(1);"profile"===a(0)&&t&&(o=t.replace(/^@/,""))}const p="did:plc:"+e;return{id:p,avatar:l,rows:[["Handle",o?"@"+o:"—"],["Display name",n||"—"],["DID",p],["Account URL",o?"https://bsky.app/profile/"+o:location.href.split("?")[0],o?"https://bsky.app/profile/"+o:""],["DID URL","https://bsky.app/profile/"+p,"https://bsky.app/profile/"+p],["Created",s?r(s):"—"]]}}},{host:/(^|\.)threads\.net$|(^|\.)threads\.com$/,platform:"Threads",run:()=>{let t=null;const e=(o,n)=>{if(!(t||n>40)&&o&&"object"==typeof o)if(!Array.isArray(o)&&o.username&&o.profile_pic_url&&"pk"in o)t=o;else if(Array.isArray(o))for(const t of o)e(t,n+1);else for(const t in o)Object.prototype.hasOwnProperty.call(o,t)&&e(o[t],n+1)};for(const o of document.querySelectorAll('script[type="application/json"][data-sjs]')){try{e(JSON.parse(o.textContent),0)}catch(t){}if(t)break}if(!t){const e=document.documentElement.innerHTML,o=t=>(e.match(t)||[])[1]||"",n=o(/"pk":"(\d+)"/),r=o(/"username":"([^"]+)"/);if(!n&&!r)return null;t={username:r,full_name:o(/"full_name":"([^"]+)"/),pk:n,biography:o(/"biography":"([^"]+)"/)}}const o=i(t.pk||t.id),n=i(t.username)||a(0).replace(/^@/,"");return{id:o||n,avatar:i(t.profile_pic_url),rows:[["Username",n?"@"+n:"—"],["Display name",i(t.full_name)||"—"],["Account ID",o||"—"],["Account URL",n?"https://www.threads.net/@"+n:location.href.split("?")[0],n?"https://www.threads.net/@"+n:""],["Followers",null!=t.follower_count?String(t.follower_count):"—"],["Bio",i(t.biography)||"—"]]}}},{host:/(^|\.)tiktok\.com$/,platform:"TikTok",run:()=>{const t=document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");if(!t)return null;let e=null;try{e=JSON.parse(t.textContent).__DEFAULT_SCOPE__}catch(t){return null}const o=e&&(e["webapp.user-detail"]||e["webapp.video-detail"]),r=o&&o.userInfo,a=r&&r.user,s=o&&o.itemInfo&&o.itemInfo.itemStruct&&o.itemInfo.itemStruct.author,l=a&&a.id?a:s;if(!l)return null;const c=r&&r.stats||{},p=i(l.uniqueId);return{id:i(l.id)||p,avatar:i(l.avatarLarger||l.avatarMedium||l.avatarThumb),rows:[["Username",p?"@"+p:"—"],["Display name",i(l.nickname)||"—"],["User ID",i(l.id)||"—"],["Account URL",p?"https://www.tiktok.com/@"+p:location.href.split("?")[0],p?"https://www.tiktok.com/@"+p:""],["Created",l.createTime?n(1e3*l.createTime):"—"],["Bio",i(l.signature)||"—"],["Followers",null!=c.followerCount?String(c.followerCount):"—"],["Likes",null!=c.heartCount?String(c.heartCount):"—"]]}}},{host:/(^|\.)snapchat\.com$/,platform:"Snapchat",run:()=>{let t=null;for(const e of document.querySelectorAll('script[type="application/ld+json"]'))try{const o=JSON.parse(e.textContent);if(o&&"ProfilePage"===o["@type"]&&o.mainEntity){t=o;break}}catch(t){}if(!t)return null;const e=t.mainEntity,o=i(e.identifier&&e.identifier.value)||i(e.alternateName)||a(0).replace(/^@/,"");let n="";for(const t of[].concat(e.interactionStatistic||[]))t&&t.interactionType&&/Follow/i.test(t.interactionType["@type"]||"")&&(n=String(t.userInteractionCount));return{id:o,avatar:i(e.image),rows:[["Username",o?"@"+o:"—"],["Display name",i(e.name)||"—"],["Followers",n||"—"],["Profile created",i(t.dateCreated)?r(i(t.dateCreated)):"—"],["Profile modified",i(t.dateModified)?r(i(t.dateModified)):"—"],["Account URL",o?"https://www.snapchat.com/@"+o:location.href.split("?")[0],o?"https://www.snapchat.com/@"+o:""]]}}},{host:/(^|\.)vk\.(com|ru)$/,platform:"VK",run:()=>{let t=null;for(const e of document.querySelectorAll("script")){const o=e.textContent||"";if(-1===o.indexOf("users.get")||-1===o.indexOf("last_seen"))continue;let n=o.match(/"method":"users\.get"[^}]*"response":\[(\{[^}]*"last_seen"[^}]*\})\]/);if(!n){const t=o.match(/"method":"users\.get"[\s\S]*?"response":\[(\{[\s\S]*?\})\]/);if(t){let e=0,o="";for(const n of t[1])if("{"===n&&e++,e>0&&(o+=n),"}"===n&&(e--,0===e))break;n=[null,o]}}if(n)try{t=JSON.parse(n[1]);break}catch(t){}}if(!t||!t.id)return null;const e=i(t.domain||t.nickname),r=i(t.bdate),a=t.city&&(t.city.title||t.city.name)?i(t.city.title||t.city.name):"";return{id:String(t.id),avatar:"",rows:[["Username",e||"—"],["Display name",o(i(t.first_name)+" "+i(t.last_name))||"—"],["User ID",String(t.id)],["Account URL","https://vk.com/"+(e||"id"+t.id),"https://vk.com/"+(e||"id"+t.id)],["Birth date",r||"—"],["Sex",1===t.sex?"Female":2===t.sex?"Male":"—"],["City",a||"—"],["Last seen",t.last_seen&&t.last_seen.time?n(1e3*t.last_seen.time):"—"]]}}},{host:/(^|\.)t\.me$|(^|\.)telegram\.me$/,platform:"Telegram",run:()=>{const t=t=>{const e=document.getElementsByClassName(t)[0];return e?o(e.innerText||e.textContent):""},e=t("tgme_page_title"),n=t("tgme_page_description"),r=t("tgme_page_extra"),a=document.getElementsByClassName("tgme_page_photo_image")[0],i=location.pathname.split("/").filter(Boolean),s=("s"===i[0]?i[1]:i[0])||"";return e||n||s?{id:s,avatar:a&&a.src||"",rows:[["Username",s?"@"+s:"—"],["Title",e||"—"],["Description",n||"—"],["Subscribers",r||"—"],["Account URL",s?"https://t.me/"+s:location.href.split("?")[0],s?"https://t.me/"+s:""]]}:null}},{host:/(^|\.)soundcloud\.com$/,platform:"SoundCloud",run:()=>{const t=window.__sc_hydration;if(!Array.isArray(t))return null;let e=null;for(const o of t)if(o&&"user"===o.hydratable&&o.data){e=o.data;break}if(!e)return null;const n=i(e.username),a=o([i(e.city),i(e.country_code||e.country)].filter(Boolean).join(", "));return{id:String(null!=e.id?e.id:""),avatar:i(e.avatar_url),rows:[["Username",n||"—"],["Full name",i(e.full_name)||"—"],["User ID",null!=e.id?String(e.id):"—"],["Account URL",i(e.permalink_url)||(n?"https://soundcloud.com/"+n:location.href.split("?")[0]),i(e.permalink_url)||""],["Location",a||"—"],["Created",e.created_at?r(e.created_at):"—"]]}}}],l=s.find(t=>t.host.test(location.hostname));if(!l)return void alert("User ID Extractor: unsupported site. Use it on facebook.com, instagram.com, x.com, bsky.app, threads.net, tiktok.com, snapchat.com, vk.com / vk.ru, t.me or soundcloud.com.");const c=l.async?await l.run():l.run();if(!c)return void alert("User ID Extractor: could not find profile data for "+l.platform+". Make sure you are on the profile page of a (public) account and that it has fully loaded.");const p=document.createElement("div");p.id=t,p.style.cssText="position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;border:1px solid #444;border-radius:10px;max-width:92vw;width:min(560px,92vw);max-height:86vh;font:14px/1.5 Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.7);display:flex;flex-direction:column";const d=document.createElement("div");d.style.cssText="display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #333;flex-shrink:0";const m=document.createElement("div");m.style.cssText="font-weight:bold;color:#1c7ed6;flex:1",m.textContent=l.platform+" — profile data";const u=document.createElement("button");u.textContent="×",u.style.cssText="background:none;border:0;color:#fff;font-size:24px;cursor:pointer;line-height:1;padding:0 4px",d.appendChild(m),d.appendChild(u),p.appendChild(d);const f=document.createElement("div");if(f.style.cssText="padding:14px 16px;overflow-y:auto",c.avatar&&/^https?:\/\//.test(c.avatar)){const t=document.createElement("img");t.src=c.avatar,t.referrerPolicy="no-referrer",t.style.cssText="width:64px;height:64px;border-radius:50%;object-fit:cover;margin-bottom:10px",t.onerror=()=>t.remove(),f.appendChild(t)}const h={};for(const t of c.rows){h[t[0]]=t[1];const e=document.createElement("div");e.style.cssText="padding:5px 0;border-bottom:1px solid #222;display:flex;gap:10px;align-items:baseline";const o=document.createElement("span");if(o.style.cssText="color:#999;min-width:120px;flex-shrink:0",o.textContent=t[0],e.appendChild(o),t[2]&&/^https?:\/\//.test(t[2])){const o=document.createElement("a");o.href=t[2],o.target="_blank",o.rel="noopener noreferrer",o.style.cssText="color:#4dabf7;word-break:break-all;text-decoration:none",o.textContent=t[1],e.appendChild(o)}else{const o=document.createElement("span");o.style.cssText='color:#fff;font-family:"Courier New",monospace;word-break:break-word;white-space:pre-wrap',o.textContent=t[1],e.appendChild(o)}f.appendChild(e)}p.appendChild(f);const y=(t,e)=>{navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t).then(()=>alert(e),()=>alert("Copy failed — clipboard blocked on this page.")):alert("Clipboard unavailable on this page.")},w=document.createElement("div");w.style.cssText="display:flex;gap:10px;padding:12px 16px;border-top:1px solid #333;flex-shrink:0";const g=(t,e)=>{const o=document.createElement("button");return o.textContent=t,o.style.cssText="background:#1c7ed6;color:#fff;border:0;border-radius:6px;padding:8px 16px;font:13px Arial;cursor:pointer",o.onclick=e,w.appendChild(o),o},x=JSON.stringify({platform:l.platform,page:location.href,extracted:(new Date).toISOString(),fields:h},null,2);g("Copy ID",()=>y(String(c.id||""),"Copied ID: "+(c.id||""))),g("Copy JSON",()=>y(x,"Copied JSON report")),p.appendChild(w);const b=t=>{"Escape"===t.key&&k()},k=()=>{p.remove(),document.removeEventListener("keydown",b)};u.onclick=k,document.addEventListener("keydown",b),document.body.appendChild(p)}catch(t){alert("User ID Extractor error: "+(t&&t.message?t.message:t))}finally{window.__userIdRunning=!1}}})();
*/
