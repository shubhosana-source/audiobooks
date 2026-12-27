// Background task: the quick natural voices (Piper), Hindi and English. Several times lighter than Kokoro, so a phone keeps up with reading.
// Each language is downloaded once from its makers' page, then kept in the browser.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs';
import Speak from './voice/lib/espeak-ng.js';
const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/', HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/', STORE = 'fast-voice';
const V = { qd_en: 'en/en_US/norman/medium/en_US-norman-medium', qd_hi: 'hi/hi_IN/pratham/medium/hi_IN-pratham-medium', qm_hi: 'hi/hi_IN/pratham/medium/hi_IN-pratham-medium', qf_hi: 'hi/hi_IN/priyamvada/medium/hi_IN-priyamvada-medium', qf_en: 'en/en_US/ljspeech/medium/en_US-ljspeech-medium', qm_en: 'en/en_US/john/medium/en_US-john-medium' };
ort.env.wasm.wasmPaths = CDN; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)) : 1;
const have = {}; const LOW = { qd_en: .94, qd_hi: .9 }; let speakMod, chain = Promise.resolve();
// A download can take minutes, so it never stands in the way of a sentence that is waiting to be read.
self.onmessage = e => { if (e.data.load || e.data.ids) run(e.data); else chain = chain.then(() => run(e.data)); };
async function file(path, tell) {
  const c = await caches.open(STORE), u = HF + path, hit = await c.match(u); if (hit) return hit;
  let r = await fetch(new URL('voice/fast/' + path.split('/').pop(), location.href)).catch(() => null);
  if (!r?.ok || /html/.test(r.headers.get('content-type') || '')) { if (tell) return big1(c, u, tell); r = await fetch(u); } if (!r.ok) throw Error('The quick voice could not be downloaded');
  const b = await r.blob(); await c.put(u, new Response(b, { headers: { 'content-length': b.size } })); return c.match(u);
}
/** A voice arrives in small pieces, each kept as soon as it is complete, so closing the page never loses what has come. */
async function big1(c, u, tell) {
  const P = 2 ** 19, key = i => u + '?piece=' + i, first = await fetch(u, { headers: { Range: 'bytes=0-0' } }), all = +(first.headers.get('content-range') || '').split('/')[1]; first.body?.cancel();
  if (first.status !== 206 || !(all > 6e7)) throw Error('The quick voice could not be downloaded');
  const count = Math.ceil(all / P), size = i => Math.min(P, all - i * P), live = {}; let done = 0, next = 0, last = 0; const todo = [];
  for (let i = 0; i < count; i++) { const h = await c.match(key(i)); if (h && (await h.blob()).size === size(i)) done += size(i); else todo.push(i); }
  const tellIt = () => { const n = Math.min(1, (done + Object.values(live).reduce((a, b) => a + b, 0)) / all); if (n - last > .002 || n === 1) postMessage({ progress: last = n, voice: tell }); }; tellIt();
  const one = async i => { for (let t = 0; ; t++) try {
    const r = await fetch(u, { headers: { Range: `bytes=${i * P}-${i * P + size(i) - 1}` }, signal: AbortSignal.timeout(240000) }); if (r.status !== 206) throw Error(r.status);
    const out = [], rd = r.body.getReader(); live[i] = 0; for (; ;) { const { done: end, value } = await rd.read(); if (end) break; out.push(value); live[i] += value.length; tellIt(); }
    if (live[i] !== size(i)) throw Error('short'); await c.put(key(i), new Response(new Blob(out))); delete live[i]; done += size(i); return;
  } catch { delete live[i]; if (t >= 4) throw Error('The voice download stopped. It continues from here when you are back on Wi-Fi.'); await new Promise(r => setTimeout(r, 1500 * (t + 1))); } };
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < todo.length) await one(todo[next++]); }));
  const bs = []; for (let i = 0; i < count; i++) bs.push(await (await c.match(key(i))).blob()); const b = new Blob(bs); if (b.size !== all) throw Error('The quick voice could not be put together');
  await c.put(u, new Response(b, { headers: { 'content-length': all } })); for (let i = 0; i < count; i++) await c.delete(key(i)); return c.match(u);
}
const get = v => have[v] ??= (async () => { const cfg = await (await file(V[v] + '.onnx.json')).json(), s = await ort.InferenceSession.create(new Uint8Array(await (await file(V[v] + '.onnx', v)).arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); return { cfg, s }; })().catch(e => { delete have[v]; throw e; });
async function sounds(t, lang) {
  t = t.replace(/^[\s\-\u2010-\u2015]+/, ''); if (!t) return ''; // a dash in front would be taken for a command
  speakMod ??= WebAssembly.compileStreaming(net('voice/lib/espeak-ng.wasm')); const mod = await speakMod;
  const e = await Speak({ instantiateWasm: (imp, cb) => { WebAssembly.instantiate(mod, imp).then(i => cb(i, mod)); return {}; }, print() { }, printErr() { }, arguments: ['--phonout', 'g', '-q', '-b', '1', '--ipa', '-v', lang, t] }); return e.FS.readFile('g', { encoding: 'utf8' }).replace(/\([a-z-]+\)/g, '').split('\n').join(' ').trim();
}
async function net(p) { const u = new URL(p, location.href), r = await fetch(u).catch(() => null); if (r?.ok) return r; const z = await fetch(u + '.gz'); if (!z.ok) throw Error('The voice files could not be loaded'); return new Response(z.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm' } }); }
/** Long text is read in pieces so that the first words come quickly. */
/** When a sentence goes on after this piece, the silence at its end is removed, so only a full stop sounds like one. */
const FULL = /[.!?:\u0964\u0965\u2026]["'\u201d\u2019)\]]*$/, tail = (f, t, rate = 24000) => { if (FULL.test(t.trim())) return f; let n = f.length; while (n > rate * .1 && Math.abs(f[n - 1]) < .011) n--; return f.slice(0, Math.min(f.length, n + (rate * .05 | 0))); };
function pieces(t, max) { const out = []; let s = t.trim(); while (s.length > max) { const w = s.slice(0, max); let i = Math.max(...['. ', '! ', '? ', '। '].map(x => w.lastIndexOf(x) + 1)); if (i < max * .35) i = Math.max(...['; ', ': ', ', ', '— '].map(x => w.lastIndexOf(x) + 1)); if (i < max * .35) i = w.lastIndexOf(' '); if (i < 1) i = max; out.push(s.slice(0, i).trim()); s = s.slice(i).trim(); } if (s) out.push(s); return out; }
async function ids(t, cfg) {
  const hi = cfg.espeak.voice === 'hi'; if (hi) t = t.replace(/[।॥|]+/g, '.').replace(/ॐ/g, 'ओम').replace(/ऽ/g, ''); t = t.replace(/[“”"‘’()\[\]*_]/g, ' ').replace(/\s+/g, ' ');
  let p = ''; for (const b of t.split(/([.,!?;:—]+(?=\s|$))/)) if (/^[.,!?;:—]+$/.test(b)) p = p.trimEnd() + (b[0] === '—' ? ',' : b[0]) + ' '; else if (b.trim()) p += await sounds(b.trim(), cfg.espeak.voice === 'hi' ? 'hi' : 'en-us') + ' ';
  const m = cfg.phoneme_id_map, o = [...m['^'], ...m['_']]; for (const c of p.trim().normalize('NFD')) if (m[c]) o.push(...m[c], ...m['_']); o.push(...m['$']); return o;
}
/** The same text as numbers for the laptop's larger voice (Kokoro), one list for each piece. */
let vocab; const SOUND = [['dʒ', 'ʤ'], ['tʃ', 'ʧ'], ['dz', 'ʣ'], ['ts', 'ʦ'], ['aɪ', 'I'], ['aʊ', 'W'], ['eɪ', 'A'], ['oʊ', 'O'], ['əʊ', 'Q'], ['ɔɪ', 'Y']];
async function big(text) {
  vocab ??= net('voice/tokenizer.json').then(r => r.json()).then(j => j.model.vocab).catch(e => { vocab = null; throw e; }); const v = await vocab, out = [], hi = /[\u0900-\u097F]/.test(text);
  for (let t of pieces(text, hi ? 170 : 260)) {
    if (!/[\p{L}\p{N}]/u.test(t)) continue; if (hi) t = t.replace(/[।॥|]+/g, '.').replace(/ॐ/g, 'ओम').replace(/ऽ/g, ''); t = t.replace(/[“”"‘’()\[\]*_]/g, x => x === '’' ? "'" : ' ').replace(/\s+/g, ' ');
    let p = ''; for (const b of t.split(/([.,!?;:—]+(?=\s|$))/)) if (/^[.,!?;:—]+$/.test(b)) p = p.trimEnd() + b[0] + ' '; else if (b.trim()) p += await sounds(b.trim(), hi ? 'hi' : 'en-us') + ' ';
    p = p.replace(/[-^\u200d\u0361]/g, ''); for (const [a, b] of SOUND) p = p.replaceAll(a, b); const x = [...p.replace(/\s+/g, ' ').trim()].map(c => v[c]).filter(c => c != null).slice(0, 508); if (x.length) out.push([0, ...x, 0]);
  } return out;
}
async function run(m) {
  try {
    if (m.ids) return postMessage({ id: m.id, ids: await big(m.text) });
    const low = LOW[m.voice] || 1, { cfg, s } = await get(m.voice); if (m.load) { await ids(cfg.espeak.voice === 'hi' ? 'नमस्ते' : 'Hello', cfg); return postMessage({ id: m.id, ok: true }); }
    const t0 = performance.now(), clips = [], rate = Math.round(cfg.audio.sample_rate * low), gap = t => new Float32Array(rate * (FULL.test(t) ? .16 : .02) | 0);
    for (const t of pieces(m.text, 220)) { if (!/[\p{L}\p{N}]/u.test(t)) continue; const x = await ids(t, cfg), i = cfg.inference, r = await s.run({ input: new ort.Tensor('int64', BigInt64Array.from(x, BigInt), [1, x.length]), input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(x.length)), [1]), scales: new ort.Tensor('float32', Float32Array.of(i.noise_scale, i.length_scale * (low < 1 ? low * 1.14 : 1.06), i.noise_w), [3]) }); clips.push(tail(r.output.data.slice(), t, rate), gap(t)); r.output.dispose?.(); }
    const all = new Float32Array(clips.reduce((n, c) => n + c.length, 0) || rate / 5 | 0); let at = 0; for (const c of clips) { all.set(c, at); at += c.length; } if (!all.every(Number.isFinite)) throw Error('the voice made a broken sound');
    if (low < 1) { const k = 1 - Math.exp(-2 * Math.PI * 90 / rate); let y = 0; for (let i = 0; i < all.length; i++) { y += k * (all[i] - y); all[i] += y * .25; } } // more chest
    let top = 0; for (const x of all) top = Math.max(top, Math.abs(x)); if (top > .05) for (let i = 0; i < all.length; i++) all[i] *= .9 / top;
    const ms = performance.now() - t0; if (m.raw) return postMessage({ id: m.id, pcm: all, rate, dur: all.length / rate, ms }, [all.buffer]); postMessage({ id: m.id, blob: wav(all, rate), dur: all.length / rate, ms });
  } catch (x) { postMessage({ id: m.id, error: String(x?.message || x) }); }
}
function wav(f, rate) { const b = new DataView(new ArrayBuffer(44 + f.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); b.setUint32(4, 36 + f.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, f.length * 2, true); for (let i = 0; i < f.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f[i])) * 32767, true); return new Blob([b.buffer], { type: 'audio/wav' }); }
