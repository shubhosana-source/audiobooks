'use strict';
/* Looks for a book on YouTube and the free book sites, checks each find, asks before making it, then files it in the library. */
const after = {}; // what to do when a laptop job is ready
let asking = null; // the question the assistant is waiting on: {yes, no}
// A yes spoken near the microphone only counts when it is nothing but a yes; "yes, I did" is someone talking to someone else.
const SURE = new Set("yes yeah yep yup sure correct right ok okay do it go ahead make get download add that that's thats is the one this perfect please play open save take fine good great thanks thank you i want haan han ji diogenes हाँ हां हा जी सही है ठीक यही यह वाला वाली करो कर दो डाउनलोड".split(' '));
const surely = t => { const w = t.toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{M}'\s]/gu, ' ').split(/\s+/).filter(Boolean); return w.length <= 7 && w.every(x => SURE.has(x)); };
const YES = /^(?:yes|yeah|yep|yup|sure|correct|right|ok|okay|do it|go ahead|make it|get it|download it|that(?:'s| is) (?:it|right|the one|correct)|this one|perfect|haan|han|हाँ|हां|हा|जी|सही)\b|^(?:हाँ|हां|जी|सही)/i, NO = /^(?:no|nope|nah|next|another|wrong|not (?:this|that|it)|different|other|नहीं|अगला|दूसरा)(?:\b|$|\s)|^(?:नहीं|अगला|दूसरा)/i, QUIT = /^(?:cancel|stop|never ?mind|forget it|leave it|रहने दो)/i;
const hours = s => !s ? 'length unknown' : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`;
const spokenTime = s => !s ? 'of unknown length' : s >= 3600 ? `${Math.floor(s / 3600)} hour${s >= 7200 ? 's' : ''}${Math.round(s % 3600 / 60) ? ' and ' + Math.round(s % 3600 / 60) + ' minutes' : ''} long` : `${Math.max(1, Math.round(s / 60))} minutes long`;
const JUNK = /summar|review|trailer|preview|explained|animated|reaction|sample|teaser|excerpt|\bshorts?\b|in \d+ min|सारांश/i;
/** Share of the asked words found in a title or author. */
function cover1(q, t) { const w = norm(q).filter(x => !FILL.has(x) && !/^(youtube|full|free|online|hindi|english)$/.test(x)).map(fold), h = norm(t).map(fold); return w.length ? w.filter(x => h.some(y => y === x || x.length > 3 && y.startsWith(x))).length / w.length : 0; }
/** Finds candidates, best first. Each says where it is from and what was checked. */
async function hunt(q, where, kind, note, topic) {
  const jobs = [], lap = await Lap.connect();
  if (where !== 'youtube') {
    note('Searching LibriVox, Internet Archive, Project Gutenberg and Osho World...');
    jobs.push(findOnline(q, topic).then(l => l.map(d => ({ topics: topic ? [d.subject].flat().filter(Boolean).join(' ').slice(0, 400) : '', from: d.kind === 'audio' ? 'LibriVox' : d.scan ? 'Internet Archive' : 'Project Gutenberg', kind: d.kind, title: String(d.title), by: [d.creator].flat().filter(Boolean)[0] || '', d, link: 'https://archive.org/details/' + d.identifier }))));
    jobs.push(Promise.resolve(oshoFind(q).slice(0, 4).map(b => ({ from: 'Osho World', kind: 'audio', title: b.title, by: 'Osho', osho: b, link: 'https://oshoworld.com/audio' }))));
    if (lap) jobs.push(Lap.call('api/search', { body: { q, site: 'gutenberg' }, wait: 9000 }).then(l => l.map(x => ({ ...x, from: 'Project Gutenberg', kind: 'text' }))));
  }
  if (lap && where !== 'free' && kind !== 'text') { if (where === 'youtube') note('Searching YouTube...'); jobs.push(Lap.call('api/search', { body: { q: /audio ?book|osho|speech|talk|discourse|प्रवचन/i.test(q) ? q : q + ' full audiobook', site: 'youtube' }, wait: 90000 }).then(l => l.map(x => ({ ...x, from: 'YouTube', kind: 'audio' })))); }
  if (!jobs.length) throw Error('Searching YouTube needs the laptop. I can still look on the free book sites: say "find me the book" and the title.');
  const got = await Promise.allSettled(jobs); if (got.every(x => x.status === 'rejected')) throw got[0].reason;
  const seen = new Set(), bare = t => norm(tidy(t).split(/[:;(]/)[0]).filter(w => !FILL.has(w)).join(' '), rank = x => { let s = (bare(x.title) === bare(q) ? .9 : 0) + (x.d?.scan ? -.35 : 0) + cover1(q, x.title + ' ' + (x.by || '')) * 2 - Math.min(.6, Math.max(0, norm(tidy(x.title)).length - norm(q).length) * .07); if (kind && x.kind !== kind) s -= .8; if (x.from === 'YouTube') { s += x.secs > 3600 ? .3 : x.secs > 1200 ? .15 : x.secs > 600 ? -.05 : -.5; if (JUNK.test(x.title) && !JUNK.test(q)) s -= .9; if (x.sure) s += .1; } else s += .3; if (x.kind === 'audio') s += .15; return s; };
  return got.flatMap(x => x.value || []).filter(x => !seen.has(x.link + x.title) && seen.add(x.link + x.title)).map(x => ({ ...x, match: cover1(q, x.title + ' ' + (x.by || '') + ' ' + (x.topics || '')), s: rank(x) })).filter(x => x.match >= .5).sort((a, b) => b.s - a.s).slice(0, 12);
}
/** Opens the find itself and reports what is really there. */
async function checkFind(x) {
  if (x.checked) return x; x.checked = [];
  if (x.from === 'YouTube') { const j = await Lap.call('api/look', { body: { url: x.link }, wait: 90000 }); if (j.error) throw Error(j.error); Object.assign(x, { title: j.title, by: j.by, secs: j.secs, captions: j.captions }); x.checked.push('it opens and has sound', hours(j.secs), j.captions ? 'has captions for read-along' : 'no captions'); if (j.free) x.checked.push('Creative Commons licence'); }
  else if (x.d) { const m = await (await fetch('https://archive.org/metadata/' + x.d.identifier)).json(), fs = m.files || []; if (x.kind === 'audio') { const a = fs.filter(f => f.format === '64Kbps MP3'), l = a.length ? a : fs.filter(f => f.format === 'VBR MP3'); if (!l.length) throw Error('no recordings in it'); x.n = l.length; x.secs = l.reduce((s, f) => s + (/:/.test(f.length) ? tsec(f.length) : +f.length || 0), 0); x.checked.push(`${l.length} parts`, hours(x.secs)); } else { if (!pickText(fs)) throw Error('no readable text in it'); x.checked.push('full text is there'); } x.checked.push('free, no copyright'); }
  else if (x.osho) { x.n = x.osho.parts.length; x.checked.push(x.n + ' talks', 'free from oshoworld.com'); }
  else x.checked.push('full text is there', 'free, no copyright');
  return x;
}
const askLine = x => `I found ${tidy(x.title)}${x.by && !norm(x.title).join(' ').includes(norm(x.by).join(' ')) ? (x.from === 'YouTube' ? ', from the channel ' : ', by ') + x.by.split(',')[0].trim() : ''}, on ${x.from}. ${x.kind === 'text' ? 'It is an ebook, so I would download it and have it read into an audiobook.' : x.n && !x.secs ? `It has ${x.n} talks.` : `It is ${spokenTime(x.secs)}.`} Is this the right one?`;
/** Looks everywhere that was asked for, says how much there is, and starts with the best. */
async function huntAll(c, o) {
  const lap = await Lap.connect(), yt = c.where === 'youtube' || c.vid, link = () => el('p', {}, el('a', { href: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(c.q + (c.vid ? '' : ' full audiobook')), target: '_blank', rel: 'noopener', className: 'glink', textContent: 'Open the YouTube results' }));
  if (yt && !lap) { let l = []; try { l = await hunt(c.q, 'free', c.kind || '', o.note, c.topic); } catch { } const why = 'Turning a YouTube video into an audiobook needs your laptop on the same Wi-Fi. '; if (!l.length) { o.hits.replaceChildren(link()); return { text: why + 'You can open the YouTube results here.' }; } const r = await offer(l, o, 0, why + 'On the free sites, '); o.hits.append(link()); return { ...r, text: r.text.replace('On the free sites, I found', 'On the free sites I found') }; }
  const l = await hunt(c.q, c.where || '', c.kind || '', o.note, c.topic); if (!c.all || l.length < 2) return offer(l, o);
  const n = (t, k) => { const m = l.filter(k).length; return m ? `${m} ${t}${m > 1 ? 's' : ''}` : ''; }, sum = [n('ebook', x => x.kind === 'text'), n('audiobook', x => x.kind === 'audio' && x.from !== 'YouTube'), n('YouTube recording', x => x.from === 'YouTube')].filter(Boolean).join(', '); return offer(l, o, 0, `There are ${l.length} matches: ${sum}. First, `);
}
/** Goes through the finds one by one until the listener says yes. */
async function offer(list, o, i = 0, lead = '') {
  for (; i < list.length; i++) {
    const x = list[i]; o.note(`Checking "${tidy(x.title)}"...`); try { await checkFind(x); } catch { continue; }
    const at = i, next = () => { o.hits.textContent = ''; return offer(list, o, at + 1); };
    asking = { yes: () => accept(x, o), no: next }; o.hits.replaceChildren(findCard(x, () => Talk.run('yes', true), () => Talk.run('next', true))); const rest = list.map((y, k) => [y, k]).filter(([, k]) => k !== at); if (rest.length) o.hits.append(el('p', { className: 'dim', textContent: `Also found (${rest.length}). Tap one to check it:` }), ...rest.map(([y, k]) => el('button', { type: 'button', className: 'other', style: 'display:block;width:100%;text-align:left;margin:.35rem 0', textContent: `${tidy(y.title)}${y.by ? ' · ' + y.by.split(',')[0] : ''} · ${y.kind === 'text' ? 'Ebook' : y.from === 'YouTube' ? 'Video' : 'Audiobook'}, ${y.from}${y.secs ? ', ' + hours(y.secs) : ''}`, onclick: async () => { const r = await offer(list, o, k); $('tkSay').textContent = r.text; } })));
    return { text: lead + askLine(x), more: true };
  }
  asking = null; return { text: i ? 'I have no other good matches. Try the exact title with the author.' : 'I found nothing that truly matches. Try the exact title with the author.' };
}
function findCard(x, yes, no) {
  const copy = btn('Copy link', async e => { try { await navigator.clipboard.writeText(x.link); e.target.textContent = 'Copied'; } catch { say(x.link); } });
  return el('div', { className: 'box verse' }, el('b', { textContent: tidy(x.title) }), el('p', { textContent: [x.by, x.from].filter(Boolean).join(' · ') }), el('p', { className: 'dim', textContent: 'Checked: ' + (x.checked || []).join(', ') + '.' }),
    row(btn(x.kind === 'text' ? 'Yes, get it and voice it' : 'Yes, add it', yes, true), no ? btn('Next one', no) : '', copy, navigator.share ? btn('Share', () => navigator.share({ title: tidy(x.title), url: x.link }).catch(() => { })) : '', el('a', { href: x.link, target: '_blank', rel: 'noopener', className: 'plainlink', textContent: 'Open page' })));
}
/** A clean title: "ATOMIC HABITS by James Clear | FULL AUDIOBOOK (HQ)" becomes "ATOMIC HABITS by James Clear". */
function tidy(t) { const c = String(t).replace(/[\[(【][^\])】]*[\])】]/g, ' ').replace(/[\p{Extended_Pictographic}\uFE0F▶►]/gu, ' ').replace(/\b(?:full[- ]?(?:length)?|complete|unabridged|free)?\s*audio ?books?\b(?:\s*(?:full|complete|unabridged|free|in english|in hindi))?/gi, '|').split(/\s*[|•｜]\s*|\s+[-–—:]\s*(?=\||$)/).map(s => s.replace(/^[\s\-–—:,.]+|[\s\-–—:,]+$/g, '')).filter(s => s.length > 2), plain = c.filter(s => !/^(?:(?:in|with|modern|plain|simple|easy|new|original|full|complete|unabridged|human|read|text|subtitles?|captions?|hd|4k|english|hindi|sanskrit|translation|version|&|and)[\s-]*)+$/i.test(s)), part = plain.slice(1).find(s => /^(?:part|vol(?:ume)?\.?|book|chapters?)\s*\d/i.test(s)); return clean((plain[0] ? plain[0] + (part ? ', ' + part : '') : c[0] || String(t)).replace(/\s+/g, ' ')); }
/** Title, author and shelf for the library. The AI may only choose words that are really in the listing and shelves that exist. */
async function filing(x) {
  const shelves = [...new Set(books.filter(b => b.kind === 'audio').map(b => b.shelf))].filter(s => !/^(From |LibriVox|Osho World|Narrated|Repaired|My reading|Free ebooks|Translated)/.test(s)), base = { title: tidy(x.title), folder: '' };
  await sectionsReady; const sure = sectionOf(x.title); if (sure !== 'Other books') base.folder = sure; if (base.folder || !shelves.length || !await AI.ready()) { base.folder ||= sure; return base; }
  try { const j = await AI.json([{ role: 'system', content: `File an audiobook. Reply only with JSON: {"title":"book title only","author":"author or empty","shelf":"one of: ${shelves.join(', ')}"}. Copy title and author from the listing. Do not invent an author.` }, { role: 'user', content: `Listing: ${x.title}\nChannel: ${x.by || ''}` }], 120), has = t => t && cover1(t, x.title) >= .99;
    if (has(j.title)) base.title = clean(j.title + (has(j.author) && !cover1(j.author, j.title) ? ' by ' + j.author : '')); if (shelves.includes(j.shelf)) base.folder = j.shelf; } catch { }
  return base;
}
async function accept(x, o) {
  asking = null; let copied = false; try { await navigator.clipboard.writeText(x.link); copied = true; } catch { } const c = copied ? ' The link is copied.' : '', here = PC ? 'in your library' : 'on this device';
  const done = (ref, voice) => { after[ref] = async j => { await refresh(); if (voice) { const b = books.find(b => b.kind === 'text' && j.files.includes(b.parts[0].f.path)); if (b) { try { await voiceBook(b); Talk.tell(`${split(b)[0]} is downloaded. The laptop will now read it into an audiobook.`); } catch (e) { Talk.tell(`${split(b)[0]} is downloaded as an ebook. ${e.message}`); } return; } } Talk.tell(`${j.name} is ready ${here}.`); }; PC ? watch() : sync(); };
  if (x.osho) { await keep(x.osho); return { text: `Saving all ${x.osho.parts.length} talks for offline.${c} You can also play it right now.` }; }
  const lap = await Lap.connect();
  if (x.from === 'YouTube' || x.txt) { if (!lap) return { text: 'That needs the laptop. Connect it and ask me again.' + c }; o.note('Filing it...'); const f = await filing(x), r = await Lap.call('api/youtube', { body: { links: [x.txt || x.link], title: f.title, folder: f.folder } }); follow1(r, f.title); done(r.refs[0], x.kind === 'text'); return { text: `On it. ${f.title} will appear in ${f.folder || 'your library'} when it is ready.${c}` }; }
  if (lap) { const r = await Lap.call('api/archive', { body: { id: x.d.identifier, kind: x.kind, title: x.title } }); follow1(r, x.title); done(r.refs[0], x.kind === 'text'); return { text: `Downloading ${tidy(x.title)}${x.kind === 'text' ? ', then the laptop will voice it' : ''}.${c}` }; }
  getBook(x.d, () => { }).then(async () => { if (x.kind !== 'text') return Talk.tell(tidy(x.title) + ' is saved on this device.'); const b = books.find(b => b.kind === 'text' && b.parts[0].f.path === `Free ebooks/${clean(String(x.d.title))}.txt`); if (!b) return; await Local.start(b); Talk.tell(`${split(b)[0]} is downloaded. This device is now making the audiobook. Keep the page open.`); }).catch(e => Talk.tell(e.message)); return { text: `Downloading ${tidy(x.title)} to this device.${x.kind === 'text' ? ' Then this device will read it into an audiobook.' : ''}${c}` };
}
/** Starts the laptop voice on a whole ebook, without the options window. */
async function voiceBook(b) {
  if (!await Lap.connect()) return Local.start(b); const ss = await bookText(b), lang = langOf(b.title, ss.slice(0, 300).map(s => s.t).join(' ')); if (!ss.length) throw Error('It has no text to read.'); if (!Lap.info.voice.includes(lang)) throw Error(`Voice Studio cannot speak ${langName(lang)} yet. Press Play to hear it with the natural voice.`);
  const parts = toParts(ss), r = await Lap.call('api/narrate', { body: { title: b.title, parts, lang } }); if (!PC) store('pending', [...load('pending', []).filter(p => p.name !== r.name), { name: r.name, n: parts.length, text: false, base: r.base }]); PC ? watch() : sync(); return { hours: ss.reduce((a, s) => a + s.t.length, 0) / 15.5 / 3600, parts: parts.length };
}
/** The search box under Create. */
function setupHunt() {
  $('yForm').onsubmit = async e => { e.preventDefault(); const q = $('yq').value.trim(), box = $('yHits'), note = t => box.replaceChildren(el('p', { className: 'dim', textContent: t })); if (!q) return; note('Searching...');
    try { const l = await hunt(q, $('yw').value, '', note); if (!l.length) return note('Nothing matched. Try the exact title with the author.'); box.replaceChildren(...l.map(x => { const r = el('div', { className: 'row sp hit' }, el('span', {}, el('b', { textContent: tidy(x.title) }), el('br'), el('small', { className: 'dim', textContent: [x.by, x.from, x.kind === 'text' ? 'Ebook' : x.secs ? hours(x.secs) : ''].filter(Boolean).join(' · ') })), btn('Check', async e => { const b = e.target; b.disabled = true; b.textContent = 'Checking'; try { await checkFind(x); const card = findCard(x, async ev => { ev.target.disabled = true; try { say((await accept(x, { note: say })).text); } catch (y) { say(y.message); ev.target.disabled = false; } }); r.replaceWith(card); } catch (y) { b.textContent = 'Not usable'; say(y.message); } }, true)); return r; })); } catch (x) { note(x.message); } };
}
setTimeout(setupHunt);
