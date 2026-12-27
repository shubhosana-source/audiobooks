// Background task: natural offline voice (Kokoro), English and Hindi. Downloaded once, then kept in the browser.
// It runs on the processor on purpose: on many graphics chips this model produces noise instead of speech.
import { KokoroTTS, env } from './voice/lib/kokoro.web.js';
import Speak from './voice/lib/espeak-ng.js';
const REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX', RATE = 24000;
const ALL = ['af_heart', 'af_bella', 'am_michael', 'am_fenrir', 'bf_emma', 'bm_george', 'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi'];
// The voice files sit next to this page; the original site is only a fallback.
const lib = f => new URL('voice/lib/' + f, location.href).href;
env.wasmPaths = { mjs: lib('ort-voice.js'), wasm: lib('ort-wasm-simd-threaded.jsep.wasm') };
const net = self.fetch.bind(self), HF = `https://huggingface.co/${REPO}/resolve/main/`;
/** The web version keeps its two large program files compressed. */
const packed = async s => { const r = await net(s + '.gz'); if (!r.ok) throw Error('The voice files could not be loaded'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm' } }); };
self.fetch = async (u, o) => { const s = String(u?.url || u); if (s.startsWith(lib('')) && s.endsWith('.wasm')) { const r = await net(u, o).catch(() => null); return r?.ok ? r : packed(s); } if (s.startsWith(HF)) try { const r = await net(new URL('voice/' + s.slice(HF.length), location.href)); if (r.ok) return r; } catch { } return net(u, o); };
let tts, chain = Promise.resolve();
self.onmessage = e => { chain = chain.then(() => run(e.data)); };

/** Voice files are small; fetching them all now means every voice also works offline later. */
async function keepVoices() {
  if (!self.caches) return; // opened over plain Wi-Fi from the laptop: nothing can be stored, the laptop serves the files
  const c = await caches.open('kokoro-voices');
  await Promise.allSettled(ALL.map(async v => { const u = `https://huggingface.co/${REPO}/resolve/main/voices/${v}.bin`; if (!await c.match(u)) { const r = await fetch(u); if (r.ok) await c.put(u, r); } }));
}
/** The model reads about 500 sounds at a time and silently drops the rest, so long text is read in pieces. */
/** When a sentence goes on after this piece, the silence at its end is removed, so only a full stop sounds like one. */
const FULL = /[.!?:\u0964\u0965\u2026]["'\u201d\u2019)\]]*$/, tail = (f, t, rate = 24000) => { if (FULL.test(t.trim())) return f; let n = f.length; while (n > rate * .1 && Math.abs(f[n - 1]) < .011) n--; return f.slice(0, Math.min(f.length, n + (rate * .05 | 0))); };
function pieces(t, max) {
  const out = []; let s = t.trim();
  while (s.length > max) {
    const w = s.slice(0, max); let i = Math.max(...['. ', '! ', '? ', '। '].map(x => w.lastIndexOf(x) + 1)); if (i < max * .35) i = Math.max(...['; ', ': ', ', ', '— '].map(x => w.lastIndexOf(x) + 1));
    if (i < max * .35) i = w.lastIndexOf(' '); if (i < 1) i = max; out.push(s.slice(0, i).trim()); s = s.slice(i).trim();
  }
  if (s) out.push(s); return out;
}
const SOUND = [['dʒ', 'ʤ'], ['tʃ', 'ʧ'], ['dz', 'ʣ'], ['ts', 'ʦ'], ['aɪ', 'I'], ['aʊ', 'W'], ['eɪ', 'A'], ['oʊ', 'O'], ['əʊ', 'Q'], ['ɔɪ', 'Y']];
let speakMod;
/** Turns Hindi or Sanskrit writing into sounds, one line per piece of text. */
async function sounds(lines) {
  lines = lines.replace(/^[\s\-\u2010-\u2015]+/, ''); if (!lines) return '';
  speakMod ??= WebAssembly.compileStreaming(fetch(new URL('voice/lib/espeak-ng.wasm', location.href)));
  const mod = await speakMod, e = await Speak({ instantiateWasm: (imp, cb) => { WebAssembly.instantiate(mod, imp).then(i => cb(i, mod)); return {}; }, print() { }, printErr() { }, arguments: ['--phonout', 'g', '-q', '-b', '1', '--ipa', '-v', 'hi', lines] });
  return e.FS.readFile('g', { encoding: 'utf8' }).split('\n').join(' ');
}
async function hindi(t) {
  t = t.replace(/[।॥|]+/g, '.').replace(/ॐ/g, 'ओम').replace(/ऽ/g, '').replace(/[“”"'‘’()\[\]*_]/g, ' ').replace(/\s+/g, ' ');
  let out = '';
  for (const bit of t.split(/([.,!?;:—]+)/)) {
    if (/^[.,!?;:—]+$/.test(bit)) { out = out.trimEnd() + bit[0] + ' '; continue; }
    if (bit.trim()) out += await sounds(bit.trim()) + ' ';
  }
  out = out.replace(/\([a-z-]+\)/g, '').replace(/[-^\u200d]/g, ''); for (const [a, b] of SOUND) out = out.replaceAll(a, b);
  return out.replace(/\s+/g, ' ').trim();
}
async function run(m) {
  try {
    if (m.load) {
      tts = await KokoroTTS.from_pretrained(REPO, { device: 'wasm', dtype: 'q8', progress_callback: p => p.status === 'progress' && p.total > 1e6 && postMessage({ progress: p.loaded / p.total }) });
      if (m.laptop) { // on the laptop its own processor speaks, several times faster than the browser can
        const here = tts.generate_from_ids.bind(tts);
        tts.generate_from_ids = async (ids, o) => {
          try {
            const r = await net('api/say', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Player': '1' }, body: JSON.stringify({ ids: Array.from(ids.data, Number), voice: o.voice }) });
            if (r.ok) { const a = new Int16Array(await r.arrayBuffer()); if (a.length) return { audio: Float32Array.from(a, x => x / 32768) }; }
          } catch { }
          return here(ids, o);
        };
      }
      await keepVoices(); await sounds('नमस्ते'); return postMessage({ id: m.id, ok: true });
    }
    const began = performance.now(), hi = /^h/.test(m.voice), clips = [];
    for (const t of pieces(m.text, hi ? 170 : 260)) {
      if (!/[\p{L}\p{N}]/u.test(t)) continue;
      let a;
      if (hi) { const ids = tts.tokenizer(await hindi(t), { truncation: true }).input_ids; a = await tts.generate_from_ids(ids, { voice: m.voice }); }
      else a = await tts.generate(t, { voice: m.voice });
      clips.push(tail(a.audio, t));
    }
    const all = new Float32Array(clips.reduce((n, c) => n + c.length, 0) || RATE / 5); let at = 0; for (const c of clips) { all.set(c, at); at += c.length; }
    if (!all.every(Number.isFinite)) throw Error('the voice made a broken sound');
    postMessage({ id: m.id, blob: wav(all), dur: all.length / RATE, ms: performance.now() - began });
  } catch (x) { postMessage({ id: m.id, error: String(x?.message || x) }); }
}
function wav(f) {
  const b = new DataView(new ArrayBuffer(44 + f.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + f.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, f.length * 2, true);
  for (let i = 0; i < f.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f[i])) * 32767, true);
  return new Blob([b.buffer], { type: 'audio/wav' });
}
