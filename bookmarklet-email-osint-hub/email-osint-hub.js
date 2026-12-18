/*!
 * Bookmarklet: Email OSINT Hub
 * Description: Collect the email addresses on the current page (mailto links, visible text, Cloudflare-obfuscated data-cfemail) and build pivot links for one address across breach, identity, search-engine, domain and Proton key-server services
 * Version: 1.0.0
 * Author: gl0bal01
 * Tags: osint, email, breach, proton, gravatar, cloudflare, investigation
 * Compatibility: all-browsers
 * Last Updated: 2026-12-17
 *
 * Use Cases:
 * - Pivot from a contact page to every public trace of an address
 * - Reveal addresses hidden behind Cloudflare email obfuscation ([email protected])
 * - Date a Proton address from the creation time of its public key
 *
 * Usage Instructions:
 * 1. Click the bookmarklet on any page (select an address first to preload it)
 * 2. Pick one of the detected addresses, or type one
 * 3. Click a service link; "Copy all links" feeds the Multi-URL Opener
 * 4. Click the bookmarklet again, press Esc or click outside to close
 *
 * Privacy:
 * The bookmarklet makes no network request. It only builds links; the address
 * leaves the browser when you click one. The Gravatar hash is computed locally
 * with WebCrypto (HTTPS pages only).
 */

javascript:(function(){
    'use strict';

    const MODAL_ID = 'email-osint-hub-modal';
    const existing = document.getElementById(MODAL_ID);
    if (existing) { existing.remove(); return; }

    try {
        const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
        // Retina image names (logo@2x.png) look like addresses
        const NOT_EMAIL = /\.(png|jpe?g|gif|svg|webp|avif|css|js)$/i;
        const PROTON_DOMAINS = ['proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me'];

        /* ------------------------------ Collect addresses ------------------------------ */
        // Cloudflare email obfuscation: hex string, first byte is the XOR key
        function decodeCfEmail(hex) {
            const key = parseInt(hex.slice(0, 2), 16);
            let out = '';
            for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
            return out;
        }

        const found = new Map(); // address -> source label
        function add(text, source) {
            for (const m of String(text || '').match(EMAIL_RE) || []) {
                const addr = m.toLowerCase();
                if (!NOT_EMAIL.test(addr) && !found.has(addr)) found.set(addr, source);
            }
        }

        document.querySelectorAll('[data-cfemail]').forEach(el => {
            try { add(decodeCfEmail(el.getAttribute('data-cfemail')), 'cloudflare'); } catch (e) { /* malformed hex */ }
        });
        document.querySelectorAll('a[href*="/cdn-cgi/l/email-protection#"]').forEach(a => {
            try { add(decodeCfEmail(a.href.split('#')[1]), 'cloudflare'); } catch (e) { /* malformed hex */ }
        });
        document.querySelectorAll('a[href^="mailto:"]').forEach(a => {
            try { add(decodeURIComponent(a.getAttribute('href').slice(7).split('?')[0]), 'mailto'); } catch (e) { add(a.getAttribute('href'), 'mailto'); }
        });
        add(document.body ? document.body.innerText : '', 'text');

        const selection = String(window.getSelection ? window.getSelection() : '').match(EMAIL_RE);

        /* ------------------------------ Link builders ------------------------------ */
        async function sha256(text) {
            if (!window.crypto || !crypto.subtle) return null; // non-HTTPS page
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
            return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
        }

        async function buildGroups(addr) {
            const e = encodeURIComponent(addr);
            const path = e.replace(/%40/g, '@'); // path segments keep a literal @ (HIBP's documented form)
            const at = addr.lastIndexOf('@');
            const local = addr.slice(0, at);
            const domain = addr.slice(at + 1);
            const q = s => encodeURIComponent('"' + s + '"');
            const proton = PROTON_DOMAINS.includes(domain);
            const hash = await sha256(addr.trim().toLowerCase());

            const groups = [
                ['Breaches & leaks', [
                    ['Have I Been Pwned', 'https://haveibeenpwned.com/account/' + path],
                    ['Intelligence X', 'https://intelx.io/?s=' + e],
                    ['DeHashed', 'https://dehashed.com/search?query=' + e]
                ]],
                ['Accounts & identity', [
                    ['Epieos', 'https://epieos.com/?q=' + e + '&t=email'],
                    ['Hunter email verifier', 'https://hunter.io/email-verifier/' + path],
                    ['GitHub commits', 'https://github.com/search?q=' + e + '&type=commits']
                ].concat(hash ? [
                    ['Gravatar profile', 'https://gravatar.com/' + hash],
                    ['Gravatar API (JSON)', 'https://api.gravatar.com/v3/profiles/' + hash]
                ] : [])],
                ['Search engines', [
                    ['Google "address"', 'https://www.google.com/search?q=' + q(addr)],
                    ['Bing "address"', 'https://www.bing.com/search?q=' + q(addr)],
                    ['DuckDuckGo "address"', 'https://duckduckgo.com/?q=' + q(addr)],
                    ['Google "username"', 'https://www.google.com/search?q=' + q(local)]
                ]],
                ['Domain: ' + domain, [
                    ['MX records (dns.google)', 'https://dns.google/query?name=' + encodeURIComponent(domain) + '&rr_type=MX'],
                    ['RDAP (registry record)', 'https://rdap.org/domain/' + encodeURIComponent(domain)],
                    ['Hunter domain search', 'https://hunter.io/search/' + encodeURIComponent(domain)]
                ]],
                // Each Proton address has its own key: the creation date belongs to that exact address
                ['Proton public key (created: = Unix time)', (proton ? PROTON_DOMAINS.map(d => local + '@' + d) : [addr]).map(a =>
                    ['Key ' + a, 'https://api.protonmail.ch/pks/lookup?op=index&search=' + encodeURIComponent(a)]
                )]
            ];
            return { groups: groups, hasHash: !!hash };
        }

        /* ------------------------------ UI ------------------------------ */
        const el = (tag, css, text) => {
            const n = document.createElement(tag);
            if (css) n.style.cssText = css;
            if (text != null) n.textContent = text;
            return n;
        };

        const overlay = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:2147483647;overflow:auto;padding:20px;box-sizing:border-box;');
        overlay.id = MODAL_ID;
        const box = el('div', 'background:#1e1e1e;color:#eee;max-width:760px;margin:2% auto;padding:18px 20px;border:1px solid #444;border-radius:8px;font:13px/1.5 Arial,Helvetica,sans-serif;');

        function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
        function onKey(ev) { if (ev.key === 'Escape') close(); }
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', ev => { if (ev.target === overlay) close(); });

        const x = el('span', 'float:right;font-size:24px;line-height:1;cursor:pointer;color:#aaa;', '×');
        x.title = 'Close (Esc)';
        x.addEventListener('click', close);
        box.appendChild(x);
        box.appendChild(el('h2', 'margin:0 0 10px;font-size:18px;color:#fff;', 'Email OSINT Hub'));

        const input = el('input', 'width:100%;box-sizing:border-box;padding:7px 9px;background:#111;color:#eee;border:1px solid #555;border-radius:4px;font:14px monospace;');
        input.type = 'email';
        input.placeholder = 'name@example.com';
        input.value = selection ? selection[0].toLowerCase() : (found.size ? found.keys().next().value : '');
        box.appendChild(input);

        const chips = el('div', 'margin:8px 0;');
        chips.appendChild(el('span', 'color:#aaa;margin-right:6px;', found.size ? found.size + ' on this page:' : 'No address found on this page.'));
        Array.from(found).slice(0, 50).forEach(([addr, source]) => {
            const b = el('button', 'margin:2px 4px 2px 0;padding:2px 8px;background:#2d2d2d;color:#8cf;border:1px solid #555;border-radius:10px;cursor:pointer;font:12px monospace;', addr);
            b.type = 'button';
            b.title = 'Found via ' + source;
            b.addEventListener('click', () => { input.value = addr; render(); });
            chips.appendChild(b);
        });
        box.appendChild(chips);

        const results = el('div', '');
        box.appendChild(results);

        const copyBtn = el('button', 'margin-top:12px;padding:5px 12px;background:#0b5ed7;color:#fff;border:0;border-radius:4px;cursor:pointer;', 'Copy all links');
        copyBtn.type = 'button';
        box.appendChild(copyBtn);

        box.appendChild(el('div', 'margin-top:12px;font-size:11px;color:#999;',
            'Links only: nothing is sent until you click. Proton: the key date is per address, and the key server can answer for addresses that do not exist; cross-check. Gravatar needs an HTTPS page (WebCrypto).'));

        let currentUrls = [];
        let renderId = 0;
        async function render() {
            const id = ++renderId;
            const addr = input.value.trim().toLowerCase();
            results.textContent = '';
            currentUrls = [];
            if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(addr)) {
                results.appendChild(el('div', 'color:#aaa;margin:8px 0;', 'Enter or pick an email address.'));
                return;
            }
            const built = await buildGroups(addr);
            if (id !== renderId) return; // a newer render started while hashing
            built.groups.forEach(([title, links]) => {
                results.appendChild(el('div', 'margin:10px 0 4px;color:#fc6;font-weight:bold;', title));
                links.forEach(([label, url]) => {
                    const a = el('a', 'display:inline-block;margin:2px 6px 2px 0;padding:3px 9px;background:#2d2d2d;color:#8cf;border:1px solid #444;border-radius:4px;text-decoration:none;', label);
                    a.href = url;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    results.appendChild(a);
                    currentUrls.push(url);
                });
            });
        }

        input.addEventListener('input', render);
        copyBtn.addEventListener('click', () => {
            const text = currentUrls.join('\n');
            const done = ok => { copyBtn.textContent = ok ? 'Copied ' + currentUrls.length + ' links' : 'Copy failed'; setTimeout(() => { copyBtn.textContent = 'Copy all links'; }, 1500); };
            const fallback = () => {
                const t = el('textarea', 'position:fixed;left:-9999px;top:0;');
                t.value = text;
                document.body.appendChild(t);
                t.select();
                let ok = false;
                try { ok = document.execCommand('copy'); } catch (e) { /* unsupported */ }
                t.remove();
                done(ok);
            };
            if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), fallback);
            else fallback();
        });

        overlay.appendChild(box);
        document.body.appendChild(overlay);
        render();
        input.focus();
    } catch (err) {
        try { console.error('Email OSINT Hub error:', err); } catch (e) { /* no console */ }
        alert('Email OSINT Hub error: ' + (err && err.message ? err.message : err));
    }
})();

/*
BOOKMARKLET CODE (copy this entire line for bookmark URL):
javascript:!function(){"use strict";const e="email-osint-hub-modal",t=document.getElementById(e);if(t)t.remove();else try{const o=/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,n=/\.(png|jpe?g|gif|svg|webp|avif|css|js)$/i,r=["proton.me","protonmail.com","protonmail.ch","pm.me"];function a(e){const t=parseInt(e.slice(0,2),16);let o="";for(let n=2;n<e.length;n+=2)o+=String.fromCharCode(parseInt(e.slice(n,n+2),16)^t);return o}const i=new Map;function c(e,t){for(const r of String(e||"").match(o)||[]){const e=r.toLowerCase();n.test(e)||i.has(e)||i.set(e,t)}}document.querySelectorAll("[data-cfemail]").forEach(e=>{try{c(a(e.getAttribute("data-cfemail")),"cloudflare")}catch(e){}}),document.querySelectorAll('a[href*="/cdn-cgi/l/email-protection#"]').forEach(e=>{try{c(a(e.href.split("#")[1]),"cloudflare")}catch(e){}}),document.querySelectorAll('a[href^="mailto:"]').forEach(e=>{try{c(decodeURIComponent(e.getAttribute("href").slice(7).split("?")[0]),"mailto")}catch(t){c(e.getAttribute("href"),"mailto")}}),c(document.body?document.body.innerText:"","text");const d=String(window.getSelection?window.getSelection():"").match(o);async function s(e){if(!window.crypto||!crypto.subtle)return null;const t=await crypto.subtle.digest("SHA-256",(new TextEncoder).encode(e));return Array.from(new Uint8Array(t),e=>e.toString(16).padStart(2,"0")).join("")}async function p(e){const t=encodeURIComponent(e),o=t.replace(/%40/g,"@"),n=e.lastIndexOf("@"),a=e.slice(0,n),i=e.slice(n+1),c=e=>encodeURIComponent('"'+e+'"'),d=r.includes(i),p=await s(e.trim().toLowerCase());return{groups:[["Breaches & leaks",[["Have I Been Pwned","https://haveibeenpwned.com/account/"+o],["Intelligence X","https://intelx.io/?s="+t],["DeHashed","https://dehashed.com/search?query="+t]]],["Accounts & identity",[["Epieos","https://epieos.com/?q="+t+"&t=email"],["Hunter email verifier","https://hunter.io/email-verifier/"+o],["GitHub commits","https://github.com/search?q="+t+"&type=commits"]].concat(p?[["Gravatar profile","https://gravatar.com/"+p],["Gravatar API (JSON)","https://api.gravatar.com/v3/profiles/"+p]]:[])],["Search engines",[['Google "address"',"https://www.google.com/search?q="+c(e)],['Bing "address"',"https://www.bing.com/search?q="+c(e)],['DuckDuckGo "address"',"https://duckduckgo.com/?q="+c(e)],['Google "username"',"https://www.google.com/search?q="+c(a)]]],["Domain: "+i,[["MX records (dns.google)","https://dns.google/query?name="+encodeURIComponent(i)+"&rr_type=MX"],["RDAP (registry record)","https://rdap.org/domain/"+encodeURIComponent(i)],["Hunter domain search","https://hunter.io/search/"+encodeURIComponent(i)]]],["Proton public key (created: = Unix time)",(d?r.map(e=>a+"@"+e):[e]).map(e=>["Key "+e,"https://api.protonmail.ch/pks/lookup?op=index&search="+encodeURIComponent(e)])]],hasHash:!!p}}const l=(e,t,o)=>{const n=document.createElement(e);return t&&(n.style.cssText=t),null!=o&&(n.textContent=o),n},m=l("div","position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:2147483647;overflow:auto;padding:20px;box-sizing:border-box;");m.id=e;const u=l("div","background:#1e1e1e;color:#eee;max-width:760px;margin:2% auto;padding:18px 20px;border:1px solid #444;border-radius:8px;font:13px/1.5 Arial,Helvetica,sans-serif;");function h(){m.remove(),document.removeEventListener("keydown",g)}function g(e){"Escape"===e.key&&h()}document.addEventListener("keydown",g),m.addEventListener("click",e=>{e.target===m&&h()});const x=l("span","float:right;font-size:24px;line-height:1;cursor:pointer;color:#aaa;","×");x.title="Close (Esc)",x.addEventListener("click",h),u.appendChild(x),u.appendChild(l("h2","margin:0 0 10px;font-size:18px;color:#fff;","Email OSINT Hub"));const f=l("input","width:100%;box-sizing:border-box;padding:7px 9px;background:#111;color:#eee;border:1px solid #555;border-radius:4px;font:14px monospace;");f.type="email",f.placeholder="name@example.com",f.value=d?d[0].toLowerCase():i.size?i.keys().next().value:"",u.appendChild(f);const b=l("div","margin:8px 0;");b.appendChild(l("span","color:#aaa;margin-right:6px;",i.size?i.size+" on this page:":"No address found on this page.")),Array.from(i).slice(0,50).forEach(([e,t])=>{const o=l("button","margin:2px 4px 2px 0;padding:2px 8px;background:#2d2d2d;color:#8cf;border:1px solid #555;border-radius:10px;cursor:pointer;font:12px monospace;",e);o.type="button",o.title="Found via "+t,o.addEventListener("click",()=>{f.value=e,k()}),b.appendChild(o)}),u.appendChild(b);const y=l("div","");u.appendChild(y);const v=l("button","margin-top:12px;padding:5px 12px;background:#0b5ed7;color:#fff;border:0;border-radius:4px;cursor:pointer;","Copy all links");v.type="button",u.appendChild(v),u.appendChild(l("div","margin-top:12px;font-size:11px;color:#999;","Links only: nothing is sent until you click. Proton: the key date is per address, and the key server can answer for addresses that do not exist; cross-check. Gravatar needs an HTTPS page (WebCrypto)."));let C=[],w=0;async function k(){const e=++w,t=f.value.trim().toLowerCase();if(y.textContent="",C=[],!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(t))return void y.appendChild(l("div","color:#aaa;margin:8px 0;","Enter or pick an email address."));const o=await p(t);e===w&&o.groups.forEach(([e,t])=>{y.appendChild(l("div","margin:10px 0 4px;color:#fc6;font-weight:bold;",e)),t.forEach(([e,t])=>{const o=l("a","display:inline-block;margin:2px 6px 2px 0;padding:3px 9px;background:#2d2d2d;color:#8cf;border:1px solid #444;border-radius:4px;text-decoration:none;",e);o.href=t,o.target="_blank",o.rel="noopener noreferrer",y.appendChild(o),C.push(t)})})}f.addEventListener("input",k),v.addEventListener("click",()=>{const e=C.join("\n"),t=e=>{v.textContent=e?"Copied "+C.length+" links":"Copy failed",setTimeout(()=>{v.textContent="Copy all links"},1500)},o=()=>{const o=l("textarea","position:fixed;left:-9999px;top:0;");o.value=e,document.body.appendChild(o),o.select();let n=!1;try{n=document.execCommand("copy")}catch(e){}o.remove(),t(n)};navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(e).then(()=>t(!0),o):o()}),m.appendChild(u),document.body.appendChild(m),k(),f.focus()}catch(E){try{console.error("Email OSINT Hub error:",E)}catch(A){}alert("Email OSINT Hub error: "+(E&&E.message?E.message:E))}}();
*/
