'use strict';
/* Any recording put into the audiobook folder by hand becomes a small file with a clean name in the right section, on this device alone. */

/* ---------- reading big recordings piece by piece, so a file of many hours never fills the memory ---------- */
const Small = (() => {
  const RATE = 24000, HZ = [44100, 48000, 32000], KB = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] }, AHZ = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const bytes = async (f, a, z) => new Uint8Array(await f.slice(Math.max(0, a), Math.min(f.size, z)).arrayBuffer()), str = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n)), u32 = (b, i) => (b[i] * 16777216) + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]), u64 = (b, i) => u32(b, i) * 4294967296 + u32(b, i + 4);
  const tag = (t, b, enc) => new TextDecoder(enc === 'utf-16' && b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : enc || 'utf-8').decode(b).replace(/[\0\uFEFF\uFFFE]/g, '').trim();
  /** A window over the file that moves along; reads in big steps. */
  function reader(f, STEP = 4 << 20) { let b = new Uint8Array(0), at = 0; return { size: f.size, has: (p, n) => p >= at && p + n <= at + b.length, async need(p, n) { b = await bytes(f, p, p + Math.max(n, STEP)); at = p; }, get b() { return b; }, get at() { return at; } }; }
  const id3 = b => b[0] === 73 && b[1] === 68 && b[2] === 51 ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0;
  async function id3tags(f) {
    const h = await bytes(f, 0, 10), end = id3(h), o = {}; if (!end) return o; const b = await bytes(f, 0, Math.min(end, 300000)), v4 = h[3] === 4; if (h[3] < 3) return o;
    for (let i = 10; i + 11 < b.length;) { const k = str(b, i, 4); if (!/^[A-Z0-9]{4}$/.test(k)) break; const n = v4 ? b[i + 4] << 21 | b[i + 5] << 14 | b[i + 6] << 7 | b[i + 7] : u32(b, i + 4), t = { TIT2: 'title', TALB: 'album', TPE1: 'artist' }[k]; if (t) o[t] = tag(k, b.subarray(i + 11, i + 10 + n), ['iso-8859-1', 'utf-16', 'utf-16be', 'utf-8'][b[i + 10]]); i += 10 + n; } if (o.album && o.album === o.artist) delete o.album, delete o.artist; return o; // download apps write the name of the channel into both
  }
  /** Where every MP3 or AAC frame starts. */
  async function framed(f, aac) {
    const r = reader(f), at = []; let table = null, i = id3(await bytes(f, 0, 10)), hz = 0, spf = 0, end = i, lost = 0;
    while (i + 9 < f.size) {
      if (!r.has(i, 2048) && !(r.at <= i && r.at + r.b.length >= f.size)) await r.need(i, 4096); const b = r.b, k = i - r.at; let h, len, s;
      if (b[k] !== 255 || (b[k + 1] & 0xE0) !== 0xE0) { i++; lost++; continue; }
      if (aac) { if ((b[k + 1] & 0xF6) !== 0xF0) { i++; continue; } h = AHZ[b[k + 2] >> 2 & 15]; len = (b[k + 3] & 3) << 11 | b[k + 4] << 3 | b[k + 5] >> 5; s = 1024; if (!h || len < 8) { i++; continue; } }
      else { const v = b[k + 1] >> 3 & 3, kb = b[k + 2] >> 4, q = b[k + 2] >> 2 & 3; if (v === 1 || (b[k + 1] >> 1 & 3) !== 1 || !kb || kb === 15 || q === 3) { i++; continue; } h = HZ[q] / (v === 3 ? 1 : v === 2 ? 2 : 4); s = v === 3 ? 1152 : 576; len = Math.floor((v === 3 ? 144 : 72) * KB[v === 3 ? 1 : 2][kb] * 1000 / h) + (b[k + 2] >> 1 & 1); }
      if (!hz && !aac && !table) { const y = k + len; if (y + 4 < b.length && (b[y] !== 255 || (b[y + 1] & 0xFE) !== (b[k + 1] & 0xFE) || (b[y + 2] & 12) !== (b[k + 2] & 12))) { i++; continue; } }
      if (hz && h !== hz || i + len + 1 < f.size && k + len < b.length && b[k + len] !== 255) { i++; continue; }
      if (!hz) { hz = h; spf = s; if (!aac && /Xing|Info/.test(str(b, k, 48))) { const j = k + str(b, k, 48).search(/Xing|Info/), fl = b[j + 7]; if ((fl & 7) === 7) table = { off: i, frames: u32(b, j + 8), size: u32(b, j + 12), toc: b.slice(j + 16, j + 116) }; i += len; continue; } } at.push(i); i += len; end = i;
    }
    const n = at.length; at.push(Math.min(end, f.size)); return n < 20 ? null : { n, hz, spf, at, table, piece: (a, z) => f.slice(at[a], at[z]).arrayBuffer() };
  }
  /** How far Chrome is off after a jump into each hundredth of an MP3; nothing when it is exact. */
  async function clock(f) { const m = await framed(f, false), t = m?.table; if (!t) return null; const n = t.frames * m.spf / m.hz, d = []; for (let i = 0; i < 100; i++) { const p = Math.floor(t.toc[i] * t.size / 256) + t.off; let a = 0, z = m.n; while (a < z) { const k = a + z >> 1; m.at[k] < p ? a = k + 1 : z = k; } d.push(Math.round((a * m.spf / m.hz - i * n / 100) * 100) / 100); } d[0] = 0; return { n, d }; }
  const boxes = function* (b, i, z) { while (i + 8 <= z) { let n = u32(b, i), h = 8; if (n === 1) { n = u64(b, i + 8); h = 16; } if (n === 0) n = z - i; if (n < h) return; yield { t: str(b, i + 4, 4), a: i + h, z: Math.min(z, i + n) }; i += n; } };
  const find = (b, a, z, ...p) => { let r = { a, z }; for (const t of p) { let hit = null; for (const x of boxes(b, r.a, r.z)) if (x.t === t) { hit = x; break; } if (!hit) return null; r = hit; } return r; };
  /** Everything about an M4A, M4B or MP4: its sound track, its names, and whether it is really a video. */
  async function mp4(f) {
    let moov = null, video = false, snd = null; const frag = [], tops = []; for (let i = 0; i + 8 <= f.size;) { const h = await bytes(f, i, i + 16); let n = u32(h, 0); if (n === 1) n = u64(h, 8); if (!n) n = f.size - i; if (n < 8) break; const t = str(h, 4, 4); if (t === 'moov') moov = await bytes(f, i, i + n); if (t === 'moof') tops.push([i, n]); i += n; }
    if (!moov) throw Error('the file is not complete'); const m = find(moov, 0, moov.length, 'moov'), tags = {};
    for (const x of boxes(moov, m.a, m.z)) if (x.t === 'trak') {
      const md = find(moov, x.a, x.z, 'mdia'); if (!md) continue; const kind = str(moov, find(moov, md.a, md.z, 'hdlr').a + 8, 4), st = find(moov, md.a, md.z, 'minf', 'stbl'), sd = st && find(moov, st.a, st.z, 'stsd'); if (!sd) continue; const e = sd.a + 8, codec = str(moov, e + 4, 4);
      if (kind === 'vide' && !/jpe?g|png/i.test(codec)) video = true; if (kind === 'soun' && !snd) snd = { id: u32(moov, find(moov, x.a, x.z, 'tkhd').a + (moov[find(moov, x.a, x.z, 'tkhd').a] ? 20 : 12)), st, e, codec, v: moov[e + 17] };
    }
    const il = find(moov, m.a, m.z, 'udta', 'meta'); if (il) { const l = find(moov, il.a + 4, il.z, 'ilst'); if (l) for (const x of boxes(moov, l.a, l.z)) { const k = { '\xa9nam': 'title', '\xa9alb': 'album', '\xa9ART': 'artist' }[x.t], d = k && find(moov, x.a, x.z, 'data'); if (d) tags[k] = tag(k, moov.subarray(d.a + 8, d.z)); } }
    if (!snd) throw Error('there is no sound in it'); if (snd.codec !== 'mp4a') return { video, tags, src: null };
    const from = snd.e + 36 + (snd.v === 1 ? 16 : 0), ed = find(moov, from, snd.e + u32(moov, snd.e), 'esds') || find(moov, from, snd.e + u32(moov, snd.e), 'wave', 'esds'); if (!ed) return { video, tags, src: null };
    let i = ed.a + 4, cfg = null; const len = () => { let n = 0, c; do { c = moov[i++]; n = n << 7 | c & 127; } while (c & 128); return n; }; while (i < ed.z && !cfg) { const t = moov[i++], n = len(); if (t === 3) i += 3; else if (t === 4) i += 13; else if (t === 5) cfg = moov.subarray(i, i + n); else i += n; } if (!cfg) return { video, tags, src: null };
    let bit = 0; const get = n => { let v = 0; while (n--) { v = v << 1 | cfg[bit >> 3] >> 7 - (bit & 7) & 1; bit++; } return v; }; let type = get(5); const fi = get(4); if (fi === 15) get(24); const ch = get(4); if (type === 5 || type === 29) { get(4); type = get(5); } if (type < 1 || type > 4 || fi > 12 || !ch) return { video, tags, src: null };
    const off = [], sz = []; const q = t => find(moov, snd.st.a, snd.st.z, t), ss = q('stsz'), sc = q('stsc'), co = q('stco') || q('co64');
    if (ss && u32(moov, ss.a + 8)) {
      const n = u32(moov, ss.a + 8), one = u32(moov, ss.a + 4), big = co.t === 'co64', cn = u32(moov, co.a + 4), rn = u32(moov, sc.a + 4); let s = 0, r = 0;
      for (let c = 0; c < cn && s < n; c++) { while (r + 1 < rn && u32(moov, sc.a + 8 + (r + 1) * 12) <= c + 1) r++; let p = big ? u64(moov, co.a + 8 + c * 8) : u32(moov, co.a + 8 + c * 4); for (let k = u32(moov, sc.a + 12 + r * 12); k-- && s < n; s++) { const l = one || u32(moov, ss.a + 12 + s * 4); off.push(p); sz.push(l); p += l; } }
    } else for (const [p0, n] of tops) { // files cut into fragments
      const b = await bytes(f, p0, p0 + n), mf = find(b, 0, b.length, 'moof'); for (const x of boxes(b, mf.a, mf.z)) if (x.t === 'traf') {
        const th = find(b, x.a, x.z, 'tfhd'), fl = u32(b, th.a) & 0xffffff; if (u32(b, th.a + 4) !== snd.id) continue; let k = th.a + 8, base = p0, def = 0; if (fl & 1) { base = u64(b, k); k += 8; } if (fl & 2) k += 4; if (fl & 8) k += 4; if (fl & 16) def = u32(b, k); let p = base;
        for (const t of boxes(b, x.a, x.z)) if (t.t === 'trun') { const g = u32(b, t.a) & 0xffffff, c = u32(b, t.a + 4); let y = t.a + 8; if (g & 1) { p = base + (u32(b, y) | 0); y += 4; } if (g & 4) y += 4; for (let e = 0; e < c; e++) { if (g & 256) y += 4; let l = def; if (g & 512) { l = u32(b, y); y += 4; } if (g & 1024) y += 4; if (g & 2048) y += 4; off.push(p); sz.push(l); p += l; } }
      }
    }
    if (!off.length) return { video, tags, src: null }; const last = off.length - 1; if (off[last] + sz[last] > f.size + 8) throw Error('the file is not complete');
    return { video, tags, src: { n: off.length, hz: AHZ[fi], spf: 1024, async piece(a, z) {
      const out = []; for (let k = a; k < z;) { let e = k + 1; while (e < z && off[e] >= off[k] && off[e] + sz[e] - off[k] < 3e6) e++; let hi = 0; for (let y = k; y < e; y++) hi = Math.max(hi, off[y] + sz[y]); const b = await bytes(f, off[k], hi); for (let y = k; y < e; y++) { const L = sz[y] + 7; out.push(new Uint8Array([255, 0xF1, type - 1 << 6 | fi << 2 | ch >> 2, (ch & 3) << 6 | L >> 11, L >> 3 & 255, (L & 7) << 5 | 31, 0xFC]), b.subarray(off[y] - off[k], off[y] - off[k] + sz[y])); } k = e; } return new Blob(out).arrayBuffer(); } } };
  }
  /** WebM as YouTube makes it: the sound inside is Opus. */
  async function webm(f) {
    const r = reader(f), off = [], sz = []; let video = false, opus = 0, head = null, i = 0, tr = null; const vint = (b, k, keep) => { let n = 1, m = 128; while (n < 9 && !(b[k] & m)) { n++; m >>= 1; } let v = keep ? b[k] : b[k] & m - 1, all = (b[k] | -m * 2 & 255) === 255 && (b[k] & m - 1) === m - 1; for (let y = 1; y < n; y++) { v = v * 256 + b[k + y]; all &&= b[k + y] === 255; } return [v, n, all]; };
    while (i + 2 < f.size) {
      if (!r.has(i, 16) && r.at + r.b.length < f.size || i < r.at) await r.need(i, 64); const k = i - r.at, b = r.b, [id, a] = vint(b, k, true), [n, c, open] = vint(b, k + a), d = i + a + c;
      if (id === 0x18538067 || id === 0x1F43B675 || id === 0x1654AE6B || id === 0xA0) { i = d; continue; }
      if (id === 0xAE) { const t = await bytes(f, d, d + n); let p = 0, num = 0, ty = 0, co = '', pr = null; while (p < t.length) { const [x, y] = vint(t, p, true), [l, w] = vint(t, p + y); p += y + w; if (x === 0xD7) num = t[p + l - 1]; if (x === 0x83) ty = t[p]; if (x === 0x86) co = str(t, p, l); if (x === 0x63A2) pr = t.slice(p, p + l); p += l; } if (ty === 1) video = true; if (ty === 2 && !tr) { tr = num; opus = co === 'A_OPUS'; head = pr; } }
      if (id === 0xA3 || id === 0xA1) { if (!r.has(d, 4)) await r.need(d, 64); const e = r.b, [t, w] = vint(e, d - r.at); if (t === tr) { if (e[d - r.at + w + 2] & 6) return { video, tags: {}, src: null }; off.push(d + w + 3); sz.push(n - w - 3); } }
      if (open) return { video, tags: {}, src: null }; i = d + n;
    }
    if (!opus || !head || off.length < 20) return { video, tags: {}, src: null }; const t0 = (await bytes(f, off[0], off[0] + 2)), cfg = t0[0] >> 3, ms = cfg < 12 ? [10, 20, 40, 60][cfg & 3] : cfg < 16 ? [10, 20][cfg & 1] : [2.5, 5, 10, 20][cfg & 3], spf = ms * 48 * [1, 2, 2, t0[1] & 63][t0[0] & 3]; head[10] = head[11] = 0;
    return { video, tags: {}, src: { n: off.length, hz: 48000, spf, async piece(a, z) { const b = await bytes(f, off[a], off[z - 1] + sz[z - 1]), out = [Ogg.page([head], 0, 0, 2), Ogg.page([new Uint8Array([79, 112, 117, 115, 84, 97, 103, 115, 0, 0, 0, 0, 0, 0, 0, 0])], 0, 1, 0)]; let q = 2; for (let k = a; k < z; k += 20) { const e = Math.min(z, k + 20), ps = []; for (let y = k; y < e; y++) ps.push(b.slice(off[y] - off[a], off[y] - off[a] + sz[y])); out.push(Ogg.page(ps, (e - a) * spf, q++, e === z ? 4 : 0)); } return new Blob(out).arrayBuffer(); } } };
  }
  async function wav(f) {
    const b = await bytes(f, 0, 200000); let i = 12, fmt = null, a = 0, n = 0; while (i + 8 < b.length) { const l = b[i + 4] | b[i + 5] << 8 | b[i + 6] << 16 | b[i + 7] * 16777216; if (str(b, i, 4) === 'fmt ') fmt = b.slice(i, i + 8 + l); if (str(b, i, 4) === 'data') { a = i + 8; n = Math.min(l, f.size - a); break; } i += 8 + l + (l & 1); } if (!fmt || !n) return null;
    const v = new DataView(fmt.buffer), hz = v.getUint32(12, true), al = v.getUint16(20, true), spf = 1024; return { n: Math.floor(n / al / spf), hz, spf, piece: (x, z) => { const L = (z - x) * spf * al, h = new Uint8Array(12 + fmt.length + 8), w = new DataView(h.buffer); h.set([82, 73, 70, 70]); w.setUint32(4, 4 + fmt.length + 8 + L, true); h.set([87, 65, 86, 69], 8); h.set(fmt, 12); h.set([100, 97, 116, 97], 12 + fmt.length); w.setUint32(16 + fmt.length, L, true); return new Blob([h, f.slice(a + x * spf * al, a + z * spf * al)]).arrayBuffer(); } };
  }
  /** Length of an Ogg file, from its last page. */
  async function oggEnd(f) { const b = await bytes(f, f.size - 200000, f.size), v = new DataView(b.buffer); for (let i = b.length - 27; i >= 0; i--) if (b[i] === 79 && b[i + 1] === 103 && b[i + 2] === 103 && b[i + 3] === 83) return Number(v.getBigInt64(i + 6, true)); return 0; }
  /** What a file really is, whatever its name says. */
  async function open(f, quick) {
    const b = await bytes(f, 0, 64), t = str(b, 0, 4); let o = { video: false, tags: {}, src: null };
    if (str(b, 4, 4) === 'ftyp') o = await mp4(f); else if (u32(b, 0) === 0x1A45DFA3) o = await webm(f); else if (t === 'RIFF') o.src = await wav(f);
    else if (t === 'OggS') { const h = await bytes(f, 0, 100); if (str(h, 28, 8) === 'OpusHead') { o.opus = true; o.secs = await oggEnd(f) / 48000; if (o.secs < 1) throw Error('the file is not complete'); } }
    else if (t !== 'fLaC') { o.tags = await id3tags(f); if (quick && f.size > 12e6) { const a = id3(b), m = await framed(f.slice(0, a + (2 << 20)), false); if (m) { o.secs = m.table ? m.table.frames * m.spf / m.hz : (f.size - m.at[0]) / ((m.at[m.n] - m.at[0]) / (m.n * m.spf / m.hz)); o.kbps = f.size * 8 / o.secs / 1000; return o; } } /* for the list the beginning is enough; the whole file is read when it is made small */ const aac = b[0] === 255 && (b[1] & 0xF6) === 0xF0; o.src = await framed(f, aac) || (aac ? null : await framed(f, true)); }
    if (o.src) o.secs = o.src.n * o.src.spf / o.src.hz; o.secs ||= await Auto.dur(f); if (!(o.secs > 0)) throw Error('this is not a recording that can be read here'); o.kbps = f.size * 8 / o.secs / 1000; return o;
  }
  const loud = p => { let s = 0; for (const x of p) s += x * x; return Math.sqrt(s / (p.length || 1)); };
  /** The rise and fall of the sound, in steps of a twentieth of a second. Two recordings never share it. */
  const shape = p => { const n = RATE / 20, o = []; for (let i = 0; i + n <= p.length; i += n) o.push(loud(p.subarray(i, i + n))); return o; };
  function match(a, b) { let top = -1; for (let d = -3; d <= 3; d++) { let n = 0, A = 0, B = 0; for (let i = 3; i < a.length - 3; i++) if (b[i + d] !== undefined) { n++; A += a[i]; B += b[i + d]; } if (n < 60) continue; A /= n; B /= n; let x = 0, y = 0, z = 0; for (let i = 3; i < a.length - 3; i++) if (b[i + d] !== undefined) { const u = a[i] - A, v = b[i + d] - B; x += u * v; y += u * u; z += v * v; } top = Math.max(top, x / Math.sqrt(y * z || 1)); } return top; }
  /** True only when another file is this very recording: the sound itself is compared at up to eight places. */
  async function twin(f, marks) {
    const l = marks.filter(m => m[1] > .003 && m[2].length > 90); if (!l.length) return false; const at = [...new Set([0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.round(i * (l.length - 1) / 7)))];
    for (const i of at) { const [t, , e] = l[i], c = await Ogg.cut(f, t, 5.5, RATE), from = Math.max(0, Math.round((t - c.at) * RATE)), m = match(e, shape(c.pcm.subarray(from, from + RATE * 5))); if (globalThis.TWIN) TWIN.push(+m.toFixed(3)); if (!(m > .9)) return false; } return true;
  }
  /** Makes the small file. Also gives how loud it is at every 40 seconds, so the result can be compared. */
  async function make(f, o, tags, tell, going) {
    const w = Ogg.writer(RATE, tags), marks = [], put = async (p, x) => { if (p.length > RATE * 6) marks.push([w.secs, loud(p.subarray(0, RATE * 5)), shape(p.subarray(0, RATE * 5))]); await w.add(p); tell(x); await calm(); }, ac = b => new OfflineAudioContext(1, 1, RATE).decodeAudioData(b), ok = () => { if (!going()) throw Error('paused'); };
    try {
      if (o.src) { const { n, hz, spf } = o.src, PRE = 12, STEP = Math.round(40 * hz / spf), pos = k => Math.round(k * spf * RATE / hz), read = k => { if (k >= n) return null; const p = (async () => Ogg.mono(await ac(await o.src.piece(Math.max(0, k - PRE), Math.min(n, k + STEP + 2)))))(); p.catch(() => { }); return p; }; let ahead = [read(0), read(STEP)]; /* the next pieces are opened while this one is made small */ for (let k = 0; k < n; k += STEP) { ok(); const a = Math.max(0, k - PRE), z = Math.min(n, k + STEP), s = await ahead.shift(); ahead.push(read(k + 2 * STEP)); const from = pos(k) - pos(a), len = pos(z) - pos(k); let p = s.slice(from, from + len); if (p.length < len) { const q = new Float32Array(len); q.set(p); p = q; } await put(p, z / n); } }
      else if (o.opus) for (let t = 0; t < o.secs - .05; t += 40) { ok(); const L = Math.min(40, o.secs - t), c = await Ogg.cut(f, t, L + 1, RATE), from = Math.max(0, Math.round((t - c.at) * RATE)), len = Math.round(L * RATE), p = new Float32Array(len); p.set(c.pcm.subarray(from, from + len)); await put(p, Math.min(1, (t + 40) / o.secs)); }
      else { if (o.secs > 2700) throw Error('this kind of file is too long for this device'); const s = Ogg.mono(await ac(await f.arrayBuffer())); o.secs = s.length / RATE; for (let i = 0; i < s.length; i += RATE * 40) { ok(); await put(s.slice(i, i + RATE * 40), Math.min(1, (i + RATE * 40) / s.length)); } }
      const out = await w.end(); return { out, secs: w.secs, marks };
    } catch (e) { w.drop(); throw e; }
  }
  /** Proves that the saved small file holds the whole recording: its length, and its sound at the start, in the middle and near the end. */
  async function same(f, secs, marks) {
    if (Math.abs(await oggEnd(f) / 48000 - secs) > 1) return false; const l = marks.filter(m => m[1] > .003); if (!l.length) return false;
    for (const [t, v] of [l[0], l[l.length >> 1], l.at(-1)]) { const c = await Ogg.cut(f, t, 5.5, RATE), from = Math.max(0, Math.round((t - c.at) * RATE)), x = loud(c.pcm.subarray(from, from + RATE * 5)); if (x < v * .6 || x > v * 1.6) return false; } return true;
  }
  /** The picture inside a recording (MP3, M4A or Opus), as raw bytes, or nothing. */
  async function pic(f) {
    const h = await bytes(f, 0, 12), img = d => { for (let i = 0; i < Math.min(d.length - 4, 600); i++) if (d[i] === 255 && d[i + 1] === 216 && d[i + 2] === 255 || d[i] === 137 && d[i + 1] === 80 && d[i + 2] === 78 && d[i + 3] === 71 || d[i] === 82 && d[i + 1] === 73 && d[i + 2] === 70 && d[i + 3] === 70) return d.slice(i); return null; };
    const end = id3(h); if (end > 20 && end < 12e6 && h[3] > 2) { const b = await bytes(f, 0, end), v4 = h[3] === 4; for (let i = 10; i + 11 < b.length;) { const k = str(b, i, 4); if (!/^[A-Z0-9]{4}$/.test(k)) break; const n = v4 ? b[i + 4] << 21 | b[i + 5] << 14 | b[i + 6] << 7 | b[i + 7] : u32(b, i + 4); if (k === 'APIC') return img(b.subarray(i + 10, i + 10 + n)); i += 10 + n; } return null; }
    if (str(h, 0, 4) === 'OggS') { const b = await bytes(f, 0, 70000), s = new TextDecoder('latin1').decode(b), i = s.search(/METADATA_BLOCK_PICTURE=/i); if (i < 0) return null; const m = s.slice(i + 23).match(/^[A-Za-z0-9+\/]+=*/); try { return m && img(Uint8Array.from(atob(m[0].slice(0, m[0].length - m[0].length % 4)), c => c.charCodeAt(0))); } catch { return null; } }
    if (str(h, 4, 4) === 'ftyp') for (let i = 0; i + 8 <= f.size;) { const h = await bytes(f, i, i + 16); let n = u32(h, 0); if (n === 1) n = u64(h, 8); if (!n) n = f.size - i; if (n < 8) break; if (str(h, 4, 4) === 'moov') { const b = await bytes(f, i, i + n), m = find(b, 0, b.length, 'moov', 'udta', 'meta'), l = m && find(b, m.a + 4, m.z, 'ilst', 'covr', 'data'); return l ? img(b.subarray(l.a + 8, l.z)) : null; } i += n; }
    return null;
  }
  return { open, make, same, twin, pic, oggEnd, clock };
})();

/* ---------- finding new files in the folder and putting them in their place ---------- */
const Tidy = (() => {
  const SOUND = /\.(?:mp3|m4a|m4b|mp4|aac|wav|flac|ogg|oga|opus|webm|mkv|wma|amr|3gp)$/i, TEXT = /\.(?:epub|pdf|txt)$/i, SUBS = /\.(?:vtt|srt|lrc)$/i, FAT = 46, isOn = () => load('tidy', false) === true, mb = n => n < 1e9 ? Math.max(1, Math.round(n / 1e6)) + ' MB' : (n / 1e9).toFixed(1) + ' GB';
  let busy = false, found = [], sizes = {}, info = '', need = false; const off = new Set(); const mark = (p, n) => p + '|' + n, seen = () => new Set(load('tidySeen', [])), note = (...m) => store('tidySeen', [...new Set([...load('tidySeen', []), ...m])].slice(-6000)), noext = p => p.replace(/\.[^.\/]+$/, '');
  /** Drops what download sites add to a name: channel, quality, codes, "full audiobook". */
  function nice(name) {
    let s = name; try { s = decodeURIComponent(s); } catch { } const was = clean(s.replace(/_/g, ' ')); const J = 'full|complete|unabridged|audio ?books?|audio|book|free|with|text|subtitles?|read ?along|hd|hq|4k|official|video|in|english|hindi|version|by|remastered|greatest|comple|entire', junk = new RegExp(`^(?:(?:${J})\\b[\\s-]*)+$`, 'i');
    s = s.replace(/^&storage&.*&/, '').replace(/\s_\s/g, ' | ').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+/gu, ' | ').replace(/\s*\u00B7\s*audio ?book preview/i, ' (preview)').replace(/\baudio ?books? with text(?: and music)?\b/ig, 'audiobook').replace(/ by General Fiction\b/i, '');
    s = s.replace(/(\p{L})_(s|t|re|ll|ve)(?![\p{L}\p{N}])/gu, "$1'$2").replace(/_/g, ' ').replace(/^\s*(?:y2mate|yt1s|ytmp3|ssyoutube|savefrom|onlymp3)[\w.]*\s*-\s*/i, '').replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/\(([^)]*)\)/g, (m, x) => /^\d{1,2}$/.test(x) || junk.test(x.trim()) || /\b(?:mp3|m4a|kbps|\d+k|\d{3,4}p|audio ?book|official|full)\b/i.test(x) ? ' ' : m);
    const ps = s.split(/\s*[|\uFF5C\u0964\u2758\u2502]+\s*/).map(x => x.trim()).filter(x => x && !junk.test(x)); s = ps.length ? ps.filter((x, i) => !i || !/audio ?books?|story|stories|channel|subscribe|classics?\b|\bfull\b/i.test(x)).slice(0, 3).join(' - ') : s;
    s = s.replace(/[\s,-]*\b(?:full|complete|unabridged)?[\s-]*(?:free[\s-]*)?audio ?books?\b(?:\s*\b(?:full|complete|unabridged|free|hd|in english|in hindi|with text|listen)\b)*/ig, ' ').replace(/\b(?:128|160|192|256|320)\s?k(?:bps)?\b|\b(?:360|480|720|1080)p\b/ig, ' ').replace(/\s+/g, ' ').replace(/^[\s\-\u2013,.:]+|[\s\-\u2013,:]+$/g, ''); s = clean(s); return s.replace(/[^\p{L}\p{N}]/gu, '').length > 2 ? s : was;
  }
  const PLAIN = /^(?:audio|track|recording|voice|videoplayback|download|file|untitled|new|chapter|part|ch|cd)?[\s\-.(]*\d*\)?$/i, NUM = /[\s\-\u2013,.:(]*(?:\b(?:chapter|part|ch|cd|disc|track|episode|ep|vol|volume|book|talk)\b|भाग|अध्याय)?[\s.#-]*\d+(?:\s*(?:of|\/)\s*\d+)?\)?$/i;
  /** The section: known names first, then what the free Open Library says about the book. */
  async function section(t) {
    await sectionsReady; const s = sectionOf(t); if (s !== 'Other books' || !navigator.onLine) return s;
    try { const q = t.replace(/\s*-\s*Part \d+$/i, '').replace(/\([^)]*\)|\b(?:by|read|part)\b/ig, ' ').replace(/\s+/g, ' ').trim().slice(0, 90), j = await (await fetch('https://openlibrary.org/search.json?limit=4&fields=title,author_name,subject&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(9000), credentials: 'omit' })).json(), ws = q.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) || [];
      let best = '', top = 0; for (const d of j.docs || []) { const n = (d.title + ' ' + (d.author_name || []).join(' ')).toLowerCase(); const who = (d.author_name || []).some(a => { const l = a.toLowerCase().split(/\s+/).pop(); return l.length > 3 && ws.includes(l); }); if (!who && ws.filter(w => n.includes(w)).length < ws.length * .6 || !d.subject) continue; for (const [name, re] of SECTIONS) { let k = d.subject.filter(x => (x.match(re) || []).length).length; if (name === 'Fiction') k = d.subject.filter(x => /\bfiction\b/i.test(x) && !/non-?\s?fiction/i.test(x)).length * .8; if (k > top) { top = k; best = name; } } if (best) break; } return best || s; } catch { return s; }
  }
  const tops = () => new Set(['Other books', ...SECTIONS.map(s => s[0].split('/')[0])]);
  /** All files that were put here by hand: too big, or not in a section. */
  let total = 0; const known = new Map();
  async function look(mine) {
    await sectionsReady; const all = []; await walk(dirs[0], '', all); const T = tops(), s = seen(), first = !load('tidySeed', 0), out = [], ok = [], names = new Set(all.map(f => f.path)); total = all.length; if (T.size < 3) throw Error('the section names are missing');
    let at = 0, told = Date.now(); for (const f of all) {
      at++; if (Date.now() - told > 1500) { told = Date.now(); info = `Looking through your folder: ${at} of ${all.length} files.`; line.textContent = info; }
      const p = f.path; if (mine.has(p)) continue; const loose = !p.includes('/') || !T.has(p.split('/')[0]), snd = SOUND.test(p); if (!snd && !(loose && TEXT.test(p))) continue; if (!loose && /\.opus$/i.test(p) && (first || s.has(p))) { if (first) ok.push(p); continue; }
      let file; try { file = await f.get(); } catch { continue; } const m = mark(p, file.size); if (s.has(m) || !file.size) continue; if (sizes[p] !== file.size) { sizes[p] = file.size; again(); continue; } // still being copied
      if (!snd) { if (!/^(?:readme|license|info)\b/i.test(p.split('/').pop()) && !SOUND.test([...names].find(x => x !== p && noext(x) === noext(p)) || '')) out.push({ path: p, size: file.size, loose, kind: 'text', o: { tags: {} } }); continue; }
      try { const o = known.get(m) || await Small.open(file, true); known.set(m, { kbps: o.kbps, video: o.video, opus: o.opus, secs: o.secs, tags: o.tags }); if (!loose && o.kbps <= FAT && !o.video) { ok.push(m); if (/\.opus$/i.test(p)) ok.push(p); continue; } out.push({ path: p, size: file.size, loose, kind: o.video ? 'video' : 'audio', small: o.opus && o.kbps <= FAT, secs: o.secs, o: { tags: o.tags } }); } catch (e) { ok.push(m); say(p.split('/').pop() + ': ' + e.message + '. It was left as it is.'); }
    }
    if (ok.length) note(...ok); store('tidySeed', 1); return out;
  }
  const inUse = x => !!cur && !au.paused && cur.b.parts[cur.i]?.f.path === x.path; // what plays now waits its turn
  let timer = 0; const again = () => { again.on = true; clearTimeout(timer); timer = setTimeout(() => { again.on = false; scan(); }, 6000); };
  /** Gives every file its new place. Files of one folder, and numbered parts of one book, stay together. */
  async function plan(l) {
    const sets = new Map(), stem = x => nice(x).replace(NUM, '').trim(), add = (k, x) => (sets.get(k) || sets.set(k, []).get(k)).push(x), loose = l.filter(x => x.loose && !x.path.includes('/'));
    for (const x of l) {
      const p = x.path.split('/'), raw = noext(p.at(-1)); if (!x.loose) { x.to = noext(x.path) + (x.kind === 'text' ? x.path.slice(noext(x.path).length) : '.opus'); x.name = split({ title: p.length > 2 ? p.at(-2) : raw, shelf: '' })[0]; add('in/' + p.slice(0, -1).join('/'), x); continue; }
      const osho = x.kind !== 'text' && Shrink.place(raw + '.mp3'); if (osho?.tags.ARTIST === 'Osho') { x.to = osho.path; x.tags = osho.tags; x.name = osho.tags.ALBUM; add('o/' + x.name, x); continue; }
      let n = nice(raw); if (PLAIN.test(n) && x.o.tags.title && !/^\d*$/.test(x.o.tags.title)) n = (p.length < 2 && /^\d/.test(raw) ? raw.match(/^\d+/)[0] + ' ' : '') + nice(x.o.tags.title); x.n = n;
      if (p.length > 1) { x.dir = p.slice(0, -1).map(nice).join('/'); add('d/' + x.dir, x); continue; } if (x.kind === 'text') { add('t/' + n, x); continue; }
      const st = stem(raw), al = x.o.tags.album && nice(x.o.tags.album), kin = k => k.length > 2 && !PLAIN.test(k) && (loose.some(y => y !== x && y.kind !== 'text' && stem(noext(y.path)) === k) || books.some(b => b.parts.length > 1 && b.key.split('/').pop() === k)); const a = st !== nice(raw) && kin(st) ? st : al && loose.some(y => y !== x && y.o.tags.album === x.o.tags.album) ? al : ''; if (a) { x.dir = a; add('d/' + a, x); } else add('s/' + n, x);
    }
    const out = []; for (const [k, xs] of sets) { let sec = ''; if (/^[dst]\//.test(k)) sec = xs[0].dir ? await section(xs[0].dir.replace(/\//g, ' ')) : ''; if (/^[dst]\//.test(k) && (!sec || sec === 'Other books')) sec = await section(xs[0].dir ? xs[0].dir.replace(/\//g, ' ') + ' ' + xs[0].n : xs[0].n + ' ' + (xs[0].o.tags.artist || ''));
      for (const x of xs) if (sec) { x.name = x.dir ? x.dir.split('/').pop() : x.n; x.to = [sec, x.dir, x.n].filter(Boolean).join('/') + (x.kind === 'text' ? x.path.match(/\.[^.]+$/)[0].toLowerCase() : '.opus'); } out.push({ name: xs[0].name, items: xs, sec: xs[0].to.split('/')[0] }); } return out;
  }
  const open1 = () => !PC && dirs.length && !locked.includes(dirs[0]);
  const left1 = () => store('tidyLeft', Local.jobs.filter(j => j.kind === 'tidy').reduce((n, j) => n + j.items.length, 0) + (isOn() ? 0 : found.length));
  async function scan() {
    if (busy || document.hidden) return; need = !!open1() && !await Shelve.can(dirs[0]); if (!open1() || need) { const left = load('tidyLeft', 0), c = $('tidyC'); if (!PC && !need && dirs.length && left && c) { found = []; info = 'Your folder is shut.'; paint(); c.hidden = false; c.replaceChildren(el('h2', { textContent: left > 1 ? `${left} recordings are waiting to be made small` : 'A recording is waiting to be made small' }), el('p', { className: 'dim', textContent: 'Android shut the folder when the app was closed or reloaded. Open it and this goes on by itself.' }), btn('Open ' + dirs[0].name, async () => { if (await unlock()) { c.hidden = true; scan(); } }, true)); return; } info = need ? 'The folder can be read, but not changed, so nothing can be made smaller yet.' : 'Your folder is not open yet.'; return paint(); } busy = true; const t0 = Date.now(); info = 'Looking through your folder now.'; paint();
    try { const mine = new Set(Local.jobs.filter(j => j.kind === 'tidy').flatMap(j => j.items.map(x => x.path))), l = (await look(mine)).filter(x => !inUse(x)); found = l.length ? await plan(l) : []; if (isOn()) { const go2 = found.map(b => ({ ...b, items: b.items.filter(x => x.kind !== 'video') })).filter(b => b.items.length); found = found.map(b => ({ ...b, items: b.items.filter(x => x.kind === 'video') })).filter(b => b.items.length); if (go2.length) await Local.tidy(go2); } const n = Local.jobs.filter(j => j.kind === 'tidy').length; info = `Last look ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: ${total} files, ${found.length ? 'new ones found' : timer && Object.keys(sizes).length && again.on ? 'new ones are being checked' : n ? 'new ones are being made small' : 'nothing new'}. It took ${Math.max(1, Math.round((Date.now() - t0) / 1000))} seconds.`; } catch (e) { console.warn('tidy', e); info = 'The last look did not work: ' + e.message; } finally { busy = false; left1(); paint(); }
  }
  const line = el('p', { className: 'dim', style: 'margin:8px 0 0' }), allow = btn('Allow changes', async () => { if (!open1()) { if (await unlock()) scan(); return; } try { await dirs[0].requestPermission({ mode: 'readwrite' }); } catch { } scan(); }, true); allow.hidden = true;
  function paint() {
    line.textContent = info; const shut = !PC && !open1() && dirs.length > 0; allow.hidden = !need && !shut; allow.textContent = shut ? 'Open ' + dirs[0].name : 'Allow changes'; const c = $('tidyC'); if (!c) return; c.replaceChildren(); c.hidden = !found.length; if (!found.length) return; const xs = found.flatMap(b => b.items), vid = xs.some(x => x.kind === 'video'), all = xs.reduce((a, x) => a + x.size, 0);
    const on = () => found.filter(b => !off.has(b.items[0].path)), go = btn('', async () => { const l = on(); found = found.filter(b => !l.includes(b)); if (!found.length) { store('tidy', true); box.checked = true; } paint(); await Local.tidy(l); say('Started. Keep this page open.'); }, true), all1 = btn('', () => { const none = !on().length; off.clear(); if (!none) for (const b of found) off.add(b.items[0].path); paint(); });
    const sum = () => { const l = on(), n = l.flatMap(b => b.items).length; go.disabled = !n; go.textContent = !n ? 'Tick a book first' : xs.length < 2 ? 'Shrink and sort it' : `Shrink and sort ${n} (${mb(l.flatMap(b => b.items).reduce((a, x) => a + x.size, 0))})`; all1.textContent = l.length ? 'Untick all' : 'Tick all'; all1.hidden = found.length < 2; }; sum();
    c.append(el('h2', { textContent: xs.length > 1 ? `${xs.length} new files in your folder` : 'New in your folder' }), el('div', { style: 'max-height:46vh;overflow:auto;margin:10px 0' }, ...found.map(b => { const k = b.items[0].path, l = el('label', { className: 'row', style: 'margin:0 0 12px;gap:12px;flex-wrap:nowrap;align-items:flex-start' }, el('input', { type: 'checkbox', checked: !off.has(k), style: 'flex:none;margin-top:4px', onchange: e => { off[e.target.checked ? 'delete' : 'add'](k); sum(); } }), el('span', { style: 'min-width:0;overflow-wrap:anywhere', textContent: `${b.name}${b.items.length > 1 ? ', ' + b.items.length + ' parts' : ''} (${mb(b.items.reduce((a, x) => a + x.size, 0))}), goes to ${b.sec}` })); return l; })),
      el('p', { className: 'dim', textContent: `This device makes them small, gives them clean names and sorts them. Each big file (${mb(all)} together) is deleted only after its small copy is saved and checked.${vid ? ' There are videos among them: only their sound is kept.' : ''}${isOn() ? '' : ' When all are ticked, later ones are done by themselves.'} A title the player does not know is looked up in the free Open Library.` }),
      row(go, all1, btn('Leave them', () => { note(...xs.map(x => mark(x.path, x.size))); found = []; paint(); })));
  }
  /** One book: every file is made small, written into its place, checked, and only then is the big one removed. */
  async function job(j, show) {
    const bad = [], done = []; let saved = 0, k = 0;
    for (const x of j.items) {
      k++; const tell = t => { j.state = t + (j.items.length > 1 ? `, ${k} of ${j.items.length}` : '') + '. Keep this page open'; show(); }; if (!open1()) throw Error('press Open ' + (dirs[0]?.name || 'your folder') + ' first'); if (!j.on) throw Error('paused');
      const f = await Shelve.read(x.path); if (!f?.size) continue; if (inUse(x)) continue;
      try {
        let out = f, secs = 0, marks = null; if (x.kind !== 'text') { tell('reading the file'); const o = await Small.open(f); if (!x.small) { const pb = await Pics.block(f, x.path, o.secs).catch(() => null), r = await Small.make(f, o, x.tags || { ...(pb ? { METADATA_BLOCK_PICTURE: pb } : {}), TITLE: x.to.split('/').pop().replace(/\.opus$/, ''), ...(x.dir ? { ALBUM: x.name } : {}), ...(o.tags.artist ? { ARTIST: o.tags.artist } : {}) }, p => tell(`making it small, ${Math.floor(p * 100)}%`), () => j.on); if (Math.abs(r.secs - o.secs) > 2) throw Error('a part of the recording could not be read'); ({ out, secs, marks } = r); } else secs = o.secs; }
        const dot = x.to.match(/\.[^.\/]+$/)[0]; let to = x.to, twin = false; for (let n = 2; to !== x.path; n++) { const h = await Shelve.read(to); if (!h?.size) break; if (secs && Math.abs(await Small.oggEnd(h) / 48000 - secs) < 1.5) { if (marks && Math.abs(h.size / out.size - 1) < .1 && await Small.twin(h, marks)) { twin = true; break; } /* the same recording, already made small here or by the other device: only the big one goes */ throw Error('you already have this one: ' + to); } to = noext(x.to) + ` (${n})` + dot; }
        if (to === x.path) { if (out === f) { note(mark(x.path, x.size)); continue; } to = noext(x.to) + ' (small)' + dot; } tell('saving it'); if (!twin && !await Shelve.write(to, out)) throw Error('it could not be saved'); const back = await Shelve.read(to), good = twin ? back?.size > 0 : back?.size === out.size && (!marks || await Small.same(back, secs, marks)); if (!good) { await Shelve.del(to); throw Error('the small copy was not perfect, so the big file was kept'); }
        const now = await Shelve.read(x.path); if (now?.size !== f.size || now.lastModified !== f.lastModified) { if (!twin) await Shelve.del(to); continue; } // it was still changing: the next look takes it again
        for (const e of ['.vtt', '.srt', '.lrc']) { const s = x.kind !== 'text' && await Shelve.read(noext(x.path) + e); if (s?.size && noext(x.path) !== noext(to) && await Shelve.write(noext(to) + e, s)) await Shelve.del(noext(x.path) + e); }
        const w = await Words.get(x.path); if (w) await Words.put(to, w); if (prog[x.path]) { prog[to] = prog[x.path]; delete prog[x.path]; store('prog', prog); } await Local.moved(new Map([[x.path, to]])); note(to, mark(to, out.size)); await Shelve.del(x.path); Pics.drop(x.path); saved += f.size - out.size; done.push(to); j.was = (j.was || 0) + f.size; j.now = (j.now || 0) + out.size;
      } catch (e) { if (e.message === 'paused') throw e; note(mark(x.path, x.size)); bad.push((j.items.length > 1 ? x.path.split('/').pop() + ': ' : '') + e.message); }
    }
    await refresh(); Pics.soon(); if (done.length) { Work.done(j.name, Work.me(), j.was, j.now); say(`${j.name} is in ${done[0].split('/')[0]}. ${saved > 1e6 ? mb(saved) + ' freed.' : ''}`); Both.made(done); if (Auto.on) (async () => { try { await Both.run(); } catch { } for (const b of books) { const ps = b.parts.filter(p => done.includes(p.f.path)); if (ps.length) try { if (b.kind === 'text') continue; await Local.listenAll(b, ps); } catch { } } })(); } if (bad.length) throw Error(bad.slice(0, 3).join('; '));
  }
  const box = el('input', { type: 'checkbox', checked: isOn(), onchange: e => { store('tidy', e.target.checked); scan(); } });
  setTimeout(() => { if (PC) return; const c = el('section', { className: 'box', hidden: true }); c.id = 'tidyC'; $('making').after(c); const l = el('label', { className: 'row', style: 'margin:0;gap:12px;flex-wrap:nowrap' }, box, el('span', { textContent: 'Shrink and sort recordings that I put into the folder myself' })); l.style.margin = 0; $('add').prepend(el('div', { className: 'box' }, l, line, allow)); paint(); }, 0);
  setInterval(scan, 60000); setTimeout(scan, 4000); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(scan, 1500); });
  return { scan, job, nice, plan, section, left: left1, skip: j => note(...j.items.map(x => mark(x.path, x.size))), get found() { return found; } };
})();
