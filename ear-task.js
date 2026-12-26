// Background task: understands speech (Whisper) and translates (Opus-MT) on this device. Models download once, then work offline.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm';
env.allowLocalModels = false;
const have = {}, NAME = { cmd: ['automatic-speech-recognition', 'onnx-community/moonshine-base-ONNX'], hear: ['automatic-speech-recognition', 'onnx-community/whisper-base'], 'hear-hi': ['automatic-speech-recognition', 'onnx-community/whisper-small'], 'en-hi': ['translation', 'Xenova/opus-mt-en-hi'], 'hi-en': ['translation', 'Xenova/opus-mt-hi-en'] };
const got = {};
const get = k => have[k] ??= pipeline(NAME[k][0], NAME[k][1], { device: 'wasm', dtype: 'q8', progress_callback: p => { if (p.status === 'progress' && p.total > 1e6) { got[p.file] = [p.loaded, p.total]; const v = Object.values(got); postMessage({ progress: v.reduce((a, x) => a + x[0], 0) / v.reduce((a, x) => a + x[1], 0) }); } } }).catch(e => { delete have[k]; throw e; });
let chain = Promise.resolve();
self.onmessage = e => { chain = chain.then(() => run(e.data)); };
async function run(m) {
  try {
    const p = await get(m.kind); if (m.load) return postMessage({ id: m.id, ok: true });
    if (m.kind === 'cmd') { const r = await p(m.pcm, { max_new_tokens: Math.ceil(m.pcm.length / 16000 * 6.5) + 6 }); return postMessage({ id: m.id, text: r.text }); } // short English commands, several times faster
    if (m.kind.startsWith('hear')) { const r = await p(m.pcm, { language: m.lang || 'en', task: 'transcribe', return_timestamps: !!m.times, max_new_tokens: 220 }); return postMessage({ id: m.id, text: r.text, chunks: r.chunks }); }
    const out = []; for (const t of m.texts) out.push((await p(t, { max_new_tokens: 400 }))[0].translation_text); postMessage({ id: m.id, texts: out });
  } catch (x) { postMessage({ id: m.id, error: String(x?.message || x) }); }
}
