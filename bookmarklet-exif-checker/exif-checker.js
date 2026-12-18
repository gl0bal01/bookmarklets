/*!
 * Bookmarklet: EXIF Image Checker
 * Description: Finds every external image on a page (img, srcset, lazy-load, CSS backgrounds), fetches each one and parses its metadata in-page — JPEG APP1/Exif/GPS, PNG tEXt/eXIf, WebP EXIF. Shows camera, dates, software and GPS coordinates with a map link, no external service needed.
 * Version: 2.0.0
 * Author: gl0bal01
 * Tags: osint, exif, images, metadata, gps, investigation
 * Compatibility: all-browsers
 * Last Updated: 2026-08-25
 *
 * Design note: v1 only inventoried images for copy/paste into exif.tools because no EXIF
 * service accepts a GET deep link (exif.tools appended URLs return 410). v2 drops the
 * middleman: EXIF is just bytes in the file, so this bookmarklet fetches each image and
 * parses it locally. exif.tools / FotoForensics buttons remain only as a fallback for
 * CORS-blocked images.
 *
 * Use Cases:
 * - Reading camera / software / GPS metadata without leaving the page
 * - Surfacing full-resolution sources hidden in srcset and lazy-load attributes
 * - Discovering CSS background images (tracking pixels, hero art) that <img> scans miss
 * - CTF and OSINT image triage workflows
 *
 * How it works:
 * - Inventories every unique external image URL on the page
 * - Fetches each URL (browser cache, CORS-permitting) and sniffs the magic bytes
 * - Parses JPEG APP1 (TIFF IFD0 + Exif IFD + GPS IFD), PNG tEXt/eXIf chunks and
 *   WebP EXIF chunks — a self-contained parser, no library
 * - Renders fields per image; GPS coordinates become decimal + a maps link
 * - Images the browser cannot read cross-origin keep the v1 fallback: Copy URL
 *   plus exif.tools / FotoForensics buttons
 *
 * Privacy: metadata is parsed in your browser and nothing is uploaded anywhere. The
 * only network activity is your own browser re-requesting the page's images
 * (usually a cache hit) — an explicit, documented exception to the repo's
 * no-external-calls design, alongside the Website Recon Scanner and Domain TLD
 * Scanner. CORS-unreadable images are never fetched successfully and stay local
 * to the fallback buttons.
 *
 * Limitations:
 * - Cross-origin images require the host to send Access-Control-Allow-Origin: *
 *   (common on CDNs; social-media CDNs usually do not — physics, not fixable)
 * - HEIC/AVIF and proprietary maker notes are not decoded
 * - Relies on current DOM markers; markup changes can hide images from the inventory
 *
 * Usage Instructions:
 * 1. Click the bookmarklet on any page with images
 * 2. Each image is fetched and checked automatically (confirm prompt above 50)
 * 3. Read the metadata inline; use the maps link for GPS
 * 4. "Only with metadata" filters the table; Check re-tries a single image
 * 5. Close with Escape, the x button, or a click on the backdrop
 */

javascript:(function () {
    'use strict';

    try {
        // Toggle guard: if already open, close and exit (prevents stacked modals and listener leaks)
        if (window.__exifCheckRunning) {
            var existing = document.getElementById('exif-check-modal');
            if (existing) existing.remove();
            window.__exifCheckRunning = false;
            return;
        }
        window.__exifCheckRunning = true;

        // EXIF services for CORS-blocked images only (paste the copied URL into them).
        // Verified 2026-08: neither supports a GET deep link.
        var SERVICES = [
            { name: 'exif.tools', url: 'https://exif.tools/' },
            { name: 'FotoForensics', url: 'https://fotoforensics.com/' }
        ];
        var LAZY_ATTRS = ['data-src', 'data-original', 'data-lazy-src'];

        /* ---------------- image inventory (page DOM only) ---------------- */

        var found = [];
        var seen = {};

        // Collect a URL: skip empty/data/blob sources, resolve to absolute, dedupe
        function add(url, type) {
            if (!url) return;
            url = String(url).trim();
            if (!url || url.indexOf('data:') === 0 || url.indexOf('blob:') === 0) return;
            try { url = new URL(url, location.href).href; } catch (e) { return; }
            if (seen[url]) return;
            seen[url] = true;
            found.push({ url: url, type: type, status: 'pending', fields: null, gps: null, note: '' });
        }

        // Pick the highest-scoring candidate from a srcset attribute ("1200w" or "2x")
        function bestFromSrcset(srcset) {
            if (!srcset) return null;
            var parts = String(srcset).split(',');
            var best = null, bestScore = -1;
            for (var i = 0; i < parts.length; i++) {
                var tok = parts[i].trim().split(/\s+/);
                if (!tok[0]) continue;
                var score = parseFloat(tok[1]) || 1;
                if (score > bestScore) { bestScore = score; best = tok[0]; }
            }
            return best;
        }

        // 1) <img> elements: rendered source, own srcset, and lazy-load attributes
        var imgs = document.getElementsByTagName('img');
        for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            add(img.currentSrc || img.src, 'img');
            add(bestFromSrcset(img.getAttribute('srcset')), 'srcset');
            for (var j = 0; j < LAZY_ATTRS.length; j++) {
                add(img.getAttribute(LAZY_ATTRS[j]), 'lazy');
            }
        }

        // 2) <picture>/<source> srcsets (largest candidate) and video posters
        var sources = document.querySelectorAll('picture source[srcset], source[type^="image"][srcset]');
        for (var k = 0; k < sources.length; k++) {
            add(bestFromSrcset(sources[k].getAttribute('srcset')), 'srcset');
        }
        var vids = document.querySelectorAll('video[poster]');
        for (var v = 0; v < vids.length; v++) add(vids[v].poster, 'poster');

        // 3) CSS background-image URLs (tracking pixels and hero art often live here)
        var els = document.querySelectorAll('*');
        for (var n = 0; n < els.length; n++) {
            var bg = '';
            try { bg = getComputedStyle(els[n]).backgroundImage || ''; } catch (e) { continue; }
            if (bg.indexOf('url(') === -1) continue;
            var re = /url\((['"]?)([^'")]+)\1\)/g, m;
            while ((m = re.exec(bg))) add(m[2], 'css-bg');
        }

        if (found.length === 0) {
            window.__exifCheckRunning = false;
            alert('No external images found on this page.');
            return;
        }

        /* ---------------- EXIF / metadata parsing (bytes in, fields out) ---------------- */

        var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8 };
        var ORIENTATION = { 1: 'normal', 3: 'rotated 180', 6: 'rotated 90 CW', 8: 'rotated 90 CCW', 2: 'mirrored', 4: 'mirrored 180', 5: 'mirrored 90 CW', 7: 'mirrored 90 CCW' };
        var TAGS = {
            ifd0: { 0x010E: 'Image description', 0x010F: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'Date modified', 0x013B: 'Artist', 0x8298: 'Copyright' },
            exif: { 0x829A: 'Exposure', 0x829D: 'F number', 0x8827: 'ISO', 0x9003: 'Date taken', 0x9004: 'Date digitized', 0x9011: 'UTC offset', 0x920A: 'Focal length', 0x9286: 'User comment', 0xA430: 'Camera owner', 0xA431: 'Body serial', 0xA434: 'Lens model' },
            gps: { 0x0001: 'Lat ref', 0x0002: 'Lat DMS', 0x0003: 'Lon ref', 0x0004: 'Lon DMS', 0x0006: 'Altitude', 0x0007: 'GPS time', 0x001D: 'GPS date' }
        };

        // Read one IFD entry value (inline when it fits in 4 bytes, else at TIFF offset)
        function readValue(view, ts, le, type, count, e) {
            var unit = TYPE_SIZE[type] || 1;
            var size = unit * count;
            var at = size <= 4 ? e + 8 : ts + view.getUint32(e + 8, le);
            if (at + size > view.byteLength) return null;
            if (type === 2) { // ASCII
                var s = '';
                for (var i = 0; i < count; i++) {
                    var c = view.getUint8(at + i);
                    if (!c) break;
                    s += String.fromCharCode(c);
                }
                return s;
            }
            var one = function (p) {
                if (type === 3) return view.getUint16(p, le);
                if (type === 4) return view.getUint32(p, le);
                if (type === 5) return [view.getUint32(p, le), view.getUint32(p + 4, le)];
                if (type === 9) return view.getInt32(p, le);
                if (type === 10) return [view.getInt32(p, le), view.getInt32(p + 4, le)];
                return view.getUint8(p);
            };
            if (count === 1) return one(at);
            var arr = [];
            for (var q = 0; q < count && q < 64; q++) arr.push(one(at + q * unit));
            return arr;
        }

        var rat = function (r) { return (r && r.length === 2) ? (r[1] ? r[0] + '/' + r[1] : String(r[0])) : String(r); };

        // Human formatting per known tag; raw strings for everything else
        function fmtVal(v, tag) {
            if (v == null) return '';
            if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number') v = [v]; // single rational
            if (Array.isArray(v) && Array.isArray(v[0])) {
                var n = v[0][0], d = v[0][1];
                if (v.length === 1 && d) {
                    if (tag === 0x829A) return n === 1 ? '1/' + d + ' s' : (n / d).toFixed(1) + ' s';
                    if (tag === 0x829D) return 'f/' + (n / d).toFixed(1);
                    if (tag === 0x920A) return (n / d).toFixed(1) + ' mm';
                    if (tag === 0x0006) return (n / d).toFixed(1) + ' m';
                }
                return v.map(rat).join(' ');
            }
            if (Array.isArray(v)) return v.join(', ');
            if (typeof v === 'number' && tag === 0x0112) return ORIENTATION[v] || String(v);
            return String(v);
        }

        // Walk one IFD; recurses into Exif (0x8769) and GPS (0x8825) sub-IFDs
        function readIfd(view, ts, le, ifdOff, label, out, depth) {
            if (depth > 4 || ifdOff < 8 || ifdOff + 2 > view.byteLength) return;
            var n = view.getUint16(ifdOff, le);
            if (n > 512) return;
            for (var i = 0; i < n; i++) {
                var e = ifdOff + 2 + i * 12;
                if (e + 12 > view.byteLength) break;
                var tag = view.getUint16(e, le);
                var type = view.getUint16(e + 2, le);
                var count = view.getUint32(e + 4, le);
                if (!TYPE_SIZE[type]) continue;
                if (tag === 0x8769 && type === 4) { readIfd(view, ts, le, ts + view.getUint32(e + 8, le), 'exif', out, depth + 1); continue; }
                if (tag === 0x8825 && type === 4) { readIfd(view, ts, le, ts + view.getUint32(e + 8, le), 'gps', out, depth + 1); continue; }
                var name = (TAGS[label] && TAGS[label][tag]) || (label === 'gps' ? 'GPS 0x' + tag.toString(16) : null);
                if (!name) continue;
                var v = readValue(view, ts, le, type, count, e);
                if (v === null || v === '' ) continue;
                if (label === 'gps') {
                    out.gpsRaw[tag] = v;
                    if (tag === 0x0006 || tag === 0x0007 || tag === 0x001D) out.fields.push([name, fmtVal(v, tag)]);
                } else {
                    out.fields.push([name, fmtVal(v, tag)]);
                }
            }
        }

        // DMS rationals -> signed decimal degrees
        function gpsDecimal(raw) {
            function dec(v) {
                if (!Array.isArray(v) || v.length < 3) return null;
                var d = v[0], m1 = v[1], s = v[2];
                function num(x) { return Array.isArray(x) && x.length === 2 && x[1] ? x[0] / x[1] : (typeof x === 'number' ? x : NaN); }
                var val = num(d) + num(m1) / 60 + num(s) / 3600;
                return isFinite(val) ? val : null;
            }
            var lat = dec(raw[0x0002]), lon = dec(raw[0x0004]);
            if (lat == null || lon == null) return null;
            if (String(raw[0x0001] || '').toUpperCase().charAt(0) === 'S') lat = -lat;
            if (String(raw[0x0003] || '').toUpperCase().charAt(0) === 'W') lon = -lon;
            if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
            return { lat: lat, lon: lon };
        }

        // TIFF block (shared by JPEG APP1, PNG eXIf, WebP EXIF)
        function parseTiff(view, ts) {
            var bo = view.getUint16(ts);
            var le = bo === 0x4949;
            if (!le && bo !== 0x4D4D) return null;
            if (view.getUint16(ts + 2, le) !== 42) return null;
            var out = { fields: [], gpsRaw: {} };
            readIfd(view, ts, le, ts + view.getUint32(ts + 4, le), 'ifd0', out, 0);
            var g = gpsDecimal(out.gpsRaw);
            if (g) out.fields.push(['GPS', g.lat.toFixed(6) + ', ' + g.lon.toFixed(6)]);
            return out;
        }

        var str4 = function (view, at) { return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3)); };

        // JPEG: walk segments to APP1 "Exif\0\0"
        function parseJpeg(view) {
            if (view.getUint16(0) !== 0xFFD8) return null;
            var off = 2;
            while (off + 4 <= view.byteLength) {
                if (view.getUint8(off) !== 0xFF) break;
                var marker = view.getUint8(off + 1);
                if (marker === 0xDA || marker === 0xD9) break;
                var len = view.getUint16(off + 2);
                if (marker === 0xE1 && len > 8 && str4(view, off + 4) === 'Exif' && view.getUint16(off + 8) === 0) {
                    return parseTiff(view, off + 10);
                }
                off += 2 + len;
            }
            return null;
        }

        // PNG: walk chunks for tEXt (key/value) and eXIf (TIFF)
        function parsePng(view) {
            if (str4(view, 0) !== '\u0089PNG') return null;
            var out = { fields: [], gpsRaw: {} };
            var off = 8;
            while (off + 12 <= view.byteLength) {
                var len = view.getUint32(off);
                var type = str4(view, off + 4);
                if (type === 'tEXt' && len > 0 && off + 12 + len <= view.byteLength) {
                    var s = '';
                    for (var i = 0; i < len; i++) {
                        var c = view.getUint8(off + 8 + i);
                        if (c === 0) { s += ': '; while (++i < len) s += String.fromCharCode(view.getUint8(off + 8 + i)); break; }
                        s += String.fromCharCode(c);
                    }
                    out.fields.push(['Text', s.trim().slice(0, 120)]);
                } else if (type === 'eXIf' && len > 8 && off + 8 + len <= view.byteLength) {
                    var t = parseTiff(view, off + 8);
                    if (t) { out.fields = out.fields.concat(t.fields); out.gpsRaw = t.gpsRaw; }
                }
                if (type === 'IEND') break;
                off += 12 + len;
            }
            return out.fields.length ? out : null;
        }

        // WebP: RIFF chunk walk for an EXIF chunk (payload starts at TIFF header or "Exif\0\0")
        function parseWebp(view) {
            if (str4(view, 0) !== 'RIFF' || str4(view, 8) !== 'WEBP') return null;
            var off = 12;
            while (off + 8 <= view.byteLength) {
                var type = str4(view, off);
                var size = view.getUint32(off + 4, true);
                var at = off + 8;
                if (type === 'EXIF' && size > 8) {
                    if (str4(view, at) === 'Exif') at += 6;
                    return parseTiff(view, at);
                }
                off += 8 + size + (size & 1);
            }
            return null;
        }

        // Sniff magic bytes; return {status, fields, gps?, note?}
        function analyze(buf) {
            var u8 = new Uint8Array(buf);
            if (u8.length < 12) return { status: 'no-exif', note: 'response too small' };
            var view = new DataView(buf);
            var isJ = u8[0] === 0xFF && u8[1] === 0xD8;
            var isP = u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47;
            var isW = u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46;
            var isG = u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46; // GIF
            if (!(isJ || isP || isW)) {
                return { status: 'no-exif', note: isG ? 'GIF has no metadata container' : 'not an image / unrecognized bytes' };
            }
            var out = isJ ? parseJpeg(view) : isP ? parsePng(view) : parseWebp(view);
            if (!out || !out.fields.length) return { status: 'no-exif', note: 'no metadata blocks' };
            return { status: 'ok', fields: out.fields.slice(0, 40) };
        }

        /* ---------------- fetch pipeline (concurrency-limited) ---------------- */

        var CONC = 4;
        var queueIdx = 0, active = 0, settled = 0;

        function pump() {
            while (active < CONC && queueIdx < found.length) {
                (function (item) {
                    active++;
                    fetch(item.url, { mode: 'cors', credentials: 'omit', redirect: 'follow' })
                        .then(function (r) {
                            if (!r.ok) throw new Error('HTTP ' + r.status);
                            return r.arrayBuffer();
                        })
                        .then(function (buf) {
                            var res = analyze(buf);
                            item.status = res.status; item.fields = res.fields; item.note = res.note || '';
                        })
                        .catch(function () {
                            item.status = 'blocked'; item.note = 'unreadable cross-origin (CORS)';
                        })
                        .then(function () {
                            active--; settled++;
                            if (!document.getElementById('exif-check-modal')) return; // closed meanwhile
                            updateRow(item);
                            updateCounter();
                            pump();
                        });
                })(found[queueIdx++]);
            }
        }

        function startScan() {
            if (found.length <= 50 || confirm('Fetch and parse ' + found.length + ' images for EXIF metadata?')) pump();
        }

        /* ---------------- UI (DOM APIs only — CSP-safe) ---------------- */

        var modal = document.createElement('div');
        modal.id = 'exif-check-modal';
        modal.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;overflow:auto;background:rgba(0,0,0,0.55);padding:20px;box-sizing:border-box;z-index:2147483647;';

        var content = document.createElement('div');
        content.style.cssText = 'background:#fefefe;margin:3% auto;padding:20px;border:1px solid #888;width:85%;max-width:1000px;font-family:Arial,Helvetica,sans-serif;color:#333;';

        function close() {
            if (modal.parentNode) modal.parentNode.removeChild(modal);
            document.removeEventListener('keydown', onKey);
            window.__exifCheckRunning = false;
        }
        function onKey(e) { if (e.key === 'Escape' || e.keyCode === 27) close(); }
        document.addEventListener('keydown', onKey);
        modal.addEventListener('click', function (e) { if (e.target === modal) close(); });

        var closeBtn = document.createElement('span');
        closeBtn.textContent = '\u00d7';
        closeBtn.title = 'Close (Esc)';
        closeBtn.style.cssText = 'color:#aaa;float:right;font-size:28px;font-weight:bold;cursor:pointer;line-height:1;margin:-5px -5px 0 0;';
        closeBtn.addEventListener('click', close);

        var title = document.createElement('h2');
        title.textContent = 'EXIF Image Checker';
        title.style.cssText = 'margin:0 0 4px 0;font-size:20px;';

        var subtitle = document.createElement('div');
        subtitle.style.cssText = 'margin:0 0 10px 0;font-size:12px;color:#666;';

        var onlyBtn = document.createElement('button');
        onlyBtn.type = 'button';
        onlyBtn.textContent = 'Only with metadata';
        onlyBtn.style.cssText = 'margin:0 0 12px 0;padding:4px 10px;font-size:11px;cursor:pointer;';
        var onlyMode = false;
        onlyBtn.addEventListener('click', function () {
            onlyMode = !onlyMode;
            onlyBtn.style.fontWeight = onlyMode ? 'bold' : 'normal';
            rows.forEach(function (r) {
                if (!r._item) return;
                var show = !onlyMode || r._item.status === 'ok';
                r.style.display = show ? '' : 'none';
            });
        });

        var table = document.createElement('table');
        table.style.cssText = 'width:100%;border-collapse:collapse;font-size:12px;';
        var thead = document.createElement('tr');
        ['Preview', 'Src', 'Image URL', 'Status', 'Metadata / Actions'].forEach(function (h) {
            var th = document.createElement('th');
            th.textContent = h;
            th.style.cssText = 'border:1px solid #ddd;padding:6px 8px;text-align:left;background:#f5f5f5;';
            thead.appendChild(th);
        });
        table.appendChild(thead);
        var tbody = document.createElement('tbody');

        // Clipboard with fallback for non-secure contexts (http pages)
        function copyText(text, done) {
            var fallback = function () {
                try {
                    var ta = document.createElement('textarea');
                    ta.value = text;
                    ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
                    document.body.appendChild(ta);
                    ta.focus();
                    ta.select();
                    var ok = document.execCommand('copy');
                    document.body.removeChild(ta);
                    done(ok);
                } catch (e) { done(false); }
            };
            if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
                navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
            } else fallback();
        }

        var STATUS_LABEL = {
            pending: ['\u2026', '#999'],
            ok: ['EXIF', '#155724'],
            'no-exif': ['clean', '#666'],
            blocked: ['CORS-blocked', '#b91c1c']
        };

        var rows = [];

        found.forEach(function (item) {
            var tr = document.createElement('tr');
            tr._item = item;
            rows.push(tr);

            var cPrev = document.createElement('td');
            cPrev.style.cssText = 'border:1px solid #ddd;padding:6px 8px;';
            var pv = document.createElement('img');
            pv.src = item.url;
            pv.alt = '';
            pv.loading = 'lazy';
            pv.referrerPolicy = 'no-referrer';
            pv.style.cssText = 'max-width:100px;max-height:100px;object-fit:contain;display:block;';
            cPrev.appendChild(pv);

            var cType = document.createElement('td');
            cType.textContent = item.type;
            cType.style.cssText = 'border:1px solid #ddd;padding:6px 8px;white-space:nowrap;color:#666;';

            var cUrl = document.createElement('td');
            cUrl.style.cssText = 'border:1px solid #ddd;padding:6px 8px;word-break:break-all;';
            var a = document.createElement('a');
            a.href = item.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = item.url;
            a.style.color = '#007bff';
            cUrl.appendChild(a);

            var cStatus = document.createElement('td');
            cStatus.style.cssText = 'border:1px solid #ddd;padding:6px 8px;white-space:nowrap;';

            var cMeta = document.createElement('td');
            cMeta.style.cssText = 'border:1px solid #ddd;padding:6px 8px;';

            tr._render = function () {
                var sl = STATUS_LABEL[item.status] || ['?', '#999'];
                cStatus.textContent = '';
                var badge = document.createElement('span');
                badge.textContent = sl[0] + (item.status === 'ok' ? ' (' + item.fields.length + ')' : '');
                badge.style.cssText = 'color:' + sl[1] + ';font-weight:bold;';
                cStatus.appendChild(badge);
                if (item.note) {
                    var nt = document.createElement('div');
                    nt.textContent = item.note;
                    nt.style.cssText = 'font-size:10px;color:#999;max-width:120px;white-space:normal;';
                    cStatus.appendChild(nt);
                }

                cMeta.textContent = '';
                if (item.status === 'ok') {
                    item.fields.forEach(function (f) {
                        var line = document.createElement('div');
                        line.style.cssText = 'margin:2px 0;';
                        var lab = document.createElement('span');
                        lab.textContent = f[0] + ': ';
                        lab.style.cssText = 'color:#666;';
                        if (f[0] === 'GPS') {
                            var mm = f[1].match(/^(-?[\d.]+), (-?[\d.]+)$/);
                            var gLink = document.createElement('a');
                            gLink.href = mm ? 'https://www.google.com/maps?q=' + mm[1] + ',' + mm[2] : 'https://www.google.com/maps';
                            gLink.target = '_blank';
                            gLink.rel = 'noopener noreferrer';
                            gLink.textContent = f[1] + ' \u2197';
                            gLink.style.color = '#007bff';
                            line.appendChild(lab);
                            line.appendChild(gLink);
                        } else {
                            var val = document.createElement('span');
                            val.textContent = f[1];
                            val.style.cssText = 'font-family:monospace;word-break:break-all;';
                            line.appendChild(lab);
                            line.appendChild(val);
                        }
                        cMeta.appendChild(line);
                    });
                } else if (item.status === 'blocked') {
                    var cp = document.createElement('button');
                    cp.type = 'button';
                    cp.textContent = 'Copy URL';
                    cp.style.cssText = 'padding:4px 8px;font-size:11px;cursor:pointer;margin-right:6px;';
                    cp.addEventListener('click', function () {
                        copyText(item.url, function (ok) {
                            cp.textContent = ok ? 'Copied!' : 'Copy failed';
                            setTimeout(function () { cp.textContent = 'Copy URL'; }, 1200);
                        });
                    });
                    cMeta.appendChild(cp);
                    SERVICES.forEach(function (svc) {
                        var sa = document.createElement('a');
                        sa.textContent = svc.name;
                        sa.href = svc.url;
                        sa.target = '_blank';
                        sa.rel = 'noopener noreferrer';
                        sa.style.cssText = 'display:inline-block;margin:0 6px 0 0;padding:4px 8px;background:#007bff;color:#fff;text-decoration:none;border-radius:4px;font-size:11px;';
                        cMeta.appendChild(sa);
                    });
                } else if (item.status === 'pending') {
                    var ck = document.createElement('button');
                    ck.type = 'button';
                    ck.textContent = 'Check';
                    ck.style.cssText = 'padding:4px 8px;font-size:11px;cursor:pointer;';
                    ck.addEventListener('click', function () {
                        ck.disabled = true;
                        // single re-check outside the queue
                        fetch(item.url, { mode: 'cors', credentials: 'omit', redirect: 'follow' })
                            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
                            .then(function (buf) {
                                var res = analyze(buf);
                                item.status = res.status; item.fields = res.fields; item.note = res.note || '';
                            })
                            .catch(function () { item.status = 'blocked'; item.note = 'unreadable cross-origin (CORS)'; })
                            .then(function () { tr._render(); updateCounter(); });
                    });
                    cMeta.appendChild(ck);
                }
            };
            tr._render();

            tr.appendChild(cPrev);
            tr.appendChild(cType);
            tr.appendChild(cUrl);
            tr.appendChild(cStatus);
            tr.appendChild(cMeta);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);

        function updateRow(item) {
            for (var i = 0; i < rows.length; i++) {
                if (rows[i]._item === item) {
                    rows[i]._render();
                    if (onlyMode) rows[i].style.display = item.status === 'ok' ? '' : 'none';
                    return;
                }
            }
        }

        function updateCounter() {
            var ok = 0, blocked = 0;
            found.forEach(function (f) {
                if (f.status === 'ok') ok++;
                else if (f.status === 'blocked') blocked++;
            });
            subtitle.textContent = found.length + ' unique image' + (found.length === 1 ? '' : 's') + ' \u00b7 ' + settled + ' checked \u00b7 ' + ok + ' with metadata' + (blocked ? ' \u00b7 ' + blocked + ' CORS-blocked' : '') + ' \u2014 parsed locally, nothing uploaded.';
        }

        var footer = document.createElement('div');
        footer.textContent = 'Images are fetched by your browser (CORS-permitting, usually a cache hit) and parsed in-page \u2014 no EXIF service is involved unless you fall back to the buttons above.';
        footer.style.cssText = 'margin-top:12px;font-size:11px;color:#777;text-align:center;';

        content.appendChild(closeBtn);
        content.appendChild(title);
        content.appendChild(subtitle);
        content.appendChild(onlyBtn);
        content.appendChild(table);
        content.appendChild(footer);
        modal.appendChild(content);
        document.body.appendChild(modal);

        updateCounter();
        startScan();
    } catch (err) {
        window.__exifCheckRunning = false;
        try { console.error('EXIF Image Checker error:', err); } catch (e) {}
        alert('EXIF Image Checker error: ' + (err && err.message ? err.message : err));
    }
})();


/*
BOOKMARKLET CODE (copy this entire line for bookmark URL):
javascript:!function(){"use strict";try{if(window.__exifCheckRunning){var e=document.getElementById("exif-check-modal");return e&&e.remove(),void(window.__exifCheckRunning=!1)}window.__exifCheckRunning=!0;var t=[{name:"exif.tools",url:"https://exif.tools/"},{name:"FotoForensics",url:"https://fotoforensics.com/"}],n=["data-src","data-original","data-lazy-src"],r=[],o={};function B(e,t){if(e&&(e=String(e).trim())&&0!==e.indexOf("data:")&&0!==e.indexOf("blob:")){try{e=new URL(e,location.href).href}catch(e){return}o[e]||(o[e]=!0,r.push({url:e,type:t,status:"pending",fields:null,gps:null,note:""}))}}function D(e){if(!e)return null;for(var t=String(e).split(","),n=null,r=-1,o=0;o<t.length;o++){var i=t[o].trim().split(/\s+/);if(i[0]){var a=parseFloat(i[1])||1;a>r&&(r=a,n=i[0])}}return n}for(var i=document.getElementsByTagName("img"),a=0;a<i.length;a++){var l=i[a];B(l.currentSrc||l.src,"img"),B(D(l.getAttribute("srcset")),"srcset");for(var d=0;d<n.length;d++)B(l.getAttribute(n[d]),"lazy")}for(var s=document.querySelectorAll('picture source[srcset], source[type^="image"][srcset]'),c=0;c<s.length;c++)B(D(s[c].getAttribute("srcset")),"srcset");for(var u=document.querySelectorAll("video[poster]"),f=0;f<u.length;f++)B(u[f].poster,"poster");for(var p=document.querySelectorAll("*"),g=0;g<p.length;g++){var m="";try{m=getComputedStyle(p[g]).backgroundImage||""}catch(ne){continue}if(-1!==m.indexOf("url("))for(var h,x=/url\((['"]?)([^'")]+)\1\)/g;h=x.exec(m);)B(h[2],"css-bg")}if(0===r.length)return window.__exifCheckRunning=!1,void alert("No external images found on this page.");var v={1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8},y={1:"normal",3:"rotated 180",6:"rotated 90 CW",8:"rotated 90 CCW",2:"mirrored",4:"mirrored 180",5:"mirrored 90 CW",7:"mirrored 90 CCW"},C={ifd0:{270:"Image description",271:"Make",272:"Model",274:"Orientation",305:"Software",306:"Date modified",315:"Artist",33432:"Copyright"},exif:{33434:"Exposure",33437:"F number",34855:"ISO",36867:"Date taken",36868:"Date digitized",36881:"UTC offset",37386:"Focal length",37510:"User comment",42032:"Camera owner",42033:"Body serial",42036:"Lens model"},gps:{1:"Lat ref",2:"Lat DMS",3:"Lon ref",4:"Lon DMS",6:"Altitude",7:"GPS time",29:"GPS date"}};function G(e,t,n,r,o,i){var a=v[r]||1,l=a*o,d=l<=4?i+8:t+e.getUint32(i+8,n);if(d+l>e.byteLength)return null;if(2===r){for(var s="",c=0;c<o;c++){var u=e.getUint8(d+c);if(!u)break;s+=String.fromCharCode(u)}return s}var f=function(t){return 3===r?e.getUint16(t,n):4===r?e.getUint32(t,n):5===r?[e.getUint32(t,n),e.getUint32(t+4,n)]:9===r?e.getInt32(t,n):10===r?[e.getInt32(t,n),e.getInt32(t+4,n)]:e.getUint8(t)};if(1===o)return f(d);for(var p=[],g=0;g<o&&g<64;g++)p.push(f(d+g*a));return p}var b=function(e){return e&&2===e.length?e[1]?e[0]+"/"+e[1]:String(e[0]):String(e)};function M(e,t){if(null==e)return"";if(Array.isArray(e)&&2===e.length&&"number"==typeof e[0]&&"number"==typeof e[1]&&(e=[e]),Array.isArray(e)&&Array.isArray(e[0])){var n=e[0][0],r=e[0][1];if(1===e.length&&r){if(33434===t)return 1===n?"1/"+r+" s":(n/r).toFixed(1)+" s";if(33437===t)return"f/"+(n/r).toFixed(1);if(37386===t)return(n/r).toFixed(1)+" mm";if(6===t)return(n/r).toFixed(1)+" m"}return e.map(b).join(" ")}return Array.isArray(e)?e.join(", "):"number"==typeof e&&274===t&&y[e]||String(e)}function W(e,t,n,r,o,i,a){if(!(a>4||r<8||r+2>e.byteLength)){var l=e.getUint16(r,n);if(!(l>512))for(var d=0;d<l;d++){var s=r+2+12*d;if(s+12>e.byteLength)break;var c=e.getUint16(s,n),u=e.getUint16(s+2,n),f=e.getUint32(s+4,n);if(v[u])if(34665!==c||4!==u)if(34853!==c||4!==u){var p=C[o]&&C[o][c]||("gps"===o?"GPS 0x"+c.toString(16):null);if(p){var g=G(e,t,n,u,f,s);null!==g&&""!==g&&("gps"===o?(i.gpsRaw[c]=g,6!==c&&7!==c&&29!==c||i.fields.push([p,M(g,c)])):i.fields.push([p,M(g,c)]))}}else W(e,t,n,t+e.getUint32(s+8,n),"gps",i,a+1);else W(e,t,n,t+e.getUint32(s+8,n),"exif",i,a+1)}}}function q(e){function t(e){if(!Array.isArray(e)||e.length<3)return null;var t=e[0],n=e[1],r=e[2];function o(e){return Array.isArray(e)&&2===e.length&&e[1]?e[0]/e[1]:"number"==typeof e?e:NaN}var i=o(t)+o(n)/60+o(r)/3600;return isFinite(i)?i:null}var n=t(e[2]),r=t(e[4]);return null==n||null==r?null:("S"===String(e[1]||"").toUpperCase().charAt(0)&&(n=-n),"W"===String(e[3]||"").toUpperCase().charAt(0)&&(r=-r),Math.abs(n)>90||Math.abs(r)>180?null:{lat:n,lon:r})}function j(e,t){var n=e.getUint16(t),r=18761===n;if(!r&&19789!==n)return null;if(42!==e.getUint16(t+2,r))return null;var o={fields:[],gpsRaw:{}};W(e,t,r,t+e.getUint32(t+4,r),"ifd0",o,0);var i=q(o.gpsRaw);return i&&o.fields.push(["GPS",i.lat.toFixed(6)+", "+i.lon.toFixed(6)]),o}var k=function(e,t){return String.fromCharCode(e.getUint8(t),e.getUint8(t+1),e.getUint8(t+2),e.getUint8(t+3))};function H(e){if(65496!==e.getUint16(0))return null;for(var t=2;t+4<=e.byteLength&&255===e.getUint8(t);){var n=e.getUint8(t+1);if(218===n||217===n)break;var r=e.getUint16(t+2);if(225===n&&r>8&&"Exif"===k(e,t+4)&&0===e.getUint16(t+8))return j(e,t+10);t+=2+r}return null}function V(e){if("PNG"!==k(e,0))return null;for(var t={fields:[],gpsRaw:{}},n=8;n+12<=e.byteLength;){var r=e.getUint32(n),o=k(e,n+4);if("tEXt"===o&&r>0&&n+12+r<=e.byteLength){for(var i="",a=0;a<r;a++){var l=e.getUint8(n+8+a);if(0===l){for(i+=": ";++a<r;)i+=String.fromCharCode(e.getUint8(n+8+a));break}i+=String.fromCharCode(l)}t.fields.push(["Text",i.trim().slice(0,120)])}else if("eXIf"===o&&r>8&&n+8+r<=e.byteLength){var d=j(e,n+8);d&&(t.fields=t.fields.concat(d.fields),t.gpsRaw=d.gpsRaw)}if("IEND"===o)break;n+=12+r}return t.fields.length?t:null}function $(e){if("RIFF"!==k(e,0)||"WEBP"!==k(e,8))return null;for(var t=12;t+8<=e.byteLength;){var n=k(e,t),r=e.getUint32(t+4,!0),o=t+8;if("EXIF"===n&&r>8)return"Exif"===k(e,o)&&(o+=6),j(e,o);t+=8+r+(1&r)}return null}function J(e){var t=new Uint8Array(e);if(t.length<12)return{status:"no-exif",note:"response too small"};var n=new DataView(e),r=255===t[0]&&216===t[1],o=137===t[0]&&80===t[1]&&78===t[2]&&71===t[3],i=82===t[0]&&73===t[1]&&70===t[2]&&70===t[3],a=71===t[0]&&73===t[1]&&70===t[2];if(!(r||o||i))return{status:"no-exif",note:a?"GIF has no metadata container":"not an image / unrecognized bytes"};var l=r?H(n):o?V(n):$(n);return l&&l.fields.length?{status:"ok",fields:l.fields.slice(0,40)}:{status:"no-exif",note:"no metadata blocks"}}var w=0,E=0,U=0;function K(){for(;E<4&&w<r.length;)(function(e){E++,fetch(e.url,{mode:"cors",credentials:"omit",redirect:"follow"}).then(function(e){if(!e.ok)throw new Error("HTTP "+e.status);return e.arrayBuffer()}).then(function(t){var n=J(t);e.status=n.status,e.fields=n.fields,e.note=n.note||""}).catch(function(){e.status="blocked",e.note="unreadable cross-origin (CORS)"}).then(function(){E--,U++,document.getElementById("exif-check-modal")&&(ee(e),te(),K())})})(r[w++])}function Q(){(r.length<=50||confirm("Fetch and parse "+r.length+" images for EXIF metadata?"))&&K()}var S=document.createElement("div");S.id="exif-check-modal",S.style.cssText="position:fixed;left:0;top:0;width:100%;height:100%;overflow:auto;background:rgba(0,0,0,0.55);padding:20px;box-sizing:border-box;z-index:2147483647;";var T=document.createElement("div");function Y(){S.parentNode&&S.parentNode.removeChild(S),document.removeEventListener("keydown",Z),window.__exifCheckRunning=!1}function Z(e){"Escape"!==e.key&&27!==e.keyCode||Y()}T.style.cssText="background:#fefefe;margin:3% auto;padding:20px;border:1px solid #888;width:85%;max-width:1000px;font-family:Arial,Helvetica,sans-serif;color:#333;",document.addEventListener("keydown",Z),S.addEventListener("click",function(e){e.target===S&&Y()});var A=document.createElement("span");A.textContent="×",A.title="Close (Esc)",A.style.cssText="color:#aaa;float:right;font-size:28px;font-weight:bold;cursor:pointer;line-height:1;margin:-5px -5px 0 0;",A.addEventListener("click",Y);var I=document.createElement("h2");I.textContent="EXIF Image Checker",I.style.cssText="margin:0 0 4px 0;font-size:20px;";var L=document.createElement("div");L.style.cssText="margin:0 0 10px 0;font-size:12px;color:#666;";var F=document.createElement("button");F.type="button",F.textContent="Only with metadata",F.style.cssText="margin:0 0 12px 0;padding:4px 10px;font-size:11px;cursor:pointer;";var _=!1;F.addEventListener("click",function(){_=!_,F.style.fontWeight=_?"bold":"normal",X.forEach(function(e){if(e._item){var t=!_||"ok"===e._item.status;e.style.display=t?"":"none"}})});var R=document.createElement("table");R.style.cssText="width:100%;border-collapse:collapse;font-size:12px;";var z=document.createElement("tr");["Preview","Src","Image URL","Status","Metadata / Actions"].forEach(function(e){var t=document.createElement("th");t.textContent=e,t.style.cssText="border:1px solid #ddd;padding:6px 8px;text-align:left;background:#f5f5f5;",z.appendChild(t)}),R.appendChild(z);var O=document.createElement("tbody");var P={pending:["…","#999"],ok:["EXIF","#155724"],"no-exif":["clean","#666"],blocked:["CORS-blocked","#b91c1c"]},X=[];function ee(e){for(var t=0;t<X.length;t++)if(X[t]._item===e)return X[t]._render(),void(_&&(X[t].style.display="ok"===e.status?"":"none"))}function te(){var e=0,t=0;r.forEach(function(n){"ok"===n.status?e++:"blocked"===n.status&&t++}),L.textContent=r.length+" unique image"+(1===r.length?"":"s")+" · "+U+" checked · "+e+" with metadata"+(t?" · "+t+" CORS-blocked":"")+" — parsed locally, nothing uploaded."}r.forEach(function(e){var n=document.createElement("tr");n._item=e,X.push(n);var r=document.createElement("td");r.style.cssText="border:1px solid #ddd;padding:6px 8px;";var o=document.createElement("img");o.src=e.url,o.alt="",o.loading="lazy",o.referrerPolicy="no-referrer",o.style.cssText="max-width:100px;max-height:100px;object-fit:contain;display:block;",r.appendChild(o);var i=document.createElement("td");i.textContent=e.type,i.style.cssText="border:1px solid #ddd;padding:6px 8px;white-space:nowrap;color:#666;";var a=document.createElement("td");a.style.cssText="border:1px solid #ddd;padding:6px 8px;word-break:break-all;";var l=document.createElement("a");l.href=e.url,l.target="_blank",l.rel="noopener noreferrer",l.textContent=e.url,l.style.color="#007bff",a.appendChild(l);var d=document.createElement("td");d.style.cssText="border:1px solid #ddd;padding:6px 8px;white-space:nowrap;";var s=document.createElement("td");s.style.cssText="border:1px solid #ddd;padding:6px 8px;",n._render=function(){var r=P[e.status]||["?","#999"];d.textContent="";var o=document.createElement("span");if(o.textContent=r[0]+("ok"===e.status?" ("+e.fields.length+")":""),o.style.cssText="color:"+r[1]+";font-weight:bold;",d.appendChild(o),e.note){var i=document.createElement("div");i.textContent=e.note,i.style.cssText="font-size:10px;color:#999;max-width:120px;white-space:normal;",d.appendChild(i)}if(s.textContent="","ok"===e.status)e.fields.forEach(function(e){var t=document.createElement("div");t.style.cssText="margin:2px 0;";var n=document.createElement("span");if(n.textContent=e[0]+": ",n.style.cssText="color:#666;","GPS"===e[0]){var r=e[1].match(/^(-?[\d.]+), (-?[\d.]+)$/),o=document.createElement("a");o.href=r?"https://www.google.com/maps?q="+r[1]+","+r[2]:"https://www.google.com/maps",o.target="_blank",o.rel="noopener noreferrer",o.textContent=e[1]+" ↗",o.style.color="#007bff",t.appendChild(n),t.appendChild(o)}else{var i=document.createElement("span");i.textContent=e[1],i.style.cssText="font-family:monospace;word-break:break-all;",t.appendChild(n),t.appendChild(i)}s.appendChild(t)});else if("blocked"===e.status){var a=document.createElement("button");a.type="button",a.textContent="Copy URL",a.style.cssText="padding:4px 8px;font-size:11px;cursor:pointer;margin-right:6px;",a.addEventListener("click",function(){var t,n,r;t=e.url,n=function(e){a.textContent=e?"Copied!":"Copy failed",setTimeout(function(){a.textContent="Copy URL"},1200)},r=function(){try{var e=document.createElement("textarea");e.value=t,e.style.cssText="position:fixed;left:-9999px;top:0;",document.body.appendChild(e),e.focus(),e.select();var r=document.execCommand("copy");document.body.removeChild(e),n(r)}catch(e){n(!1)}},navigator.clipboard&&navigator.clipboard.writeText&&window.isSecureContext?navigator.clipboard.writeText(t).then(function(){n(!0)},r):r()}),s.appendChild(a),t.forEach(function(e){var t=document.createElement("a");t.textContent=e.name,t.href=e.url,t.target="_blank",t.rel="noopener noreferrer",t.style.cssText="display:inline-block;margin:0 6px 0 0;padding:4px 8px;background:#007bff;color:#fff;text-decoration:none;border-radius:4px;font-size:11px;",s.appendChild(t)})}else if("pending"===e.status){var l=document.createElement("button");l.type="button",l.textContent="Check",l.style.cssText="padding:4px 8px;font-size:11px;cursor:pointer;",l.addEventListener("click",function(){l.disabled=!0,fetch(e.url,{mode:"cors",credentials:"omit",redirect:"follow"}).then(function(e){if(!e.ok)throw new Error("HTTP "+e.status);return e.arrayBuffer()}).then(function(t){var n=J(t);e.status=n.status,e.fields=n.fields,e.note=n.note||""}).catch(function(){e.status="blocked",e.note="unreadable cross-origin (CORS)"}).then(function(){n._render(),te()})}),s.appendChild(l)}},n._render(),n.appendChild(r),n.appendChild(i),n.appendChild(a),n.appendChild(d),n.appendChild(s),O.appendChild(n)}),R.appendChild(O);var N=document.createElement("div");N.textContent="Images are fetched by your browser (CORS-permitting, usually a cache hit) and parsed in-page — no EXIF service is involved unless you fall back to the buttons above.",N.style.cssText="margin-top:12px;font-size:11px;color:#777;text-align:center;",T.appendChild(A),T.appendChild(I),T.appendChild(L),T.appendChild(F),T.appendChild(R),T.appendChild(N),S.appendChild(T),document.body.appendChild(S),te(),Q()}catch(re){window.__exifCheckRunning=!1;try{console.error("EXIF Image Checker error:",re)}catch(oe){}alert("EXIF Image Checker error: "+(re&&re.message?re.message:re))}}();
*/
