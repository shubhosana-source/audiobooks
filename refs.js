'use strict';
/* Finds where a verse appears in the library. Every result states why it matched; nothing is guessed. */
const Refs = (() => {
  const GITA = /bhag\w*\s*g(ee|i)ta|g(ee|i)ta|गीता/i, OTHER = /ashtavakra|avadh?uta|ribhu|अष्टावक्र|अवधूत|ऋभु/i;
  const TITLES = {
    'Bhagavad Gita': t => GITA.test(t) && !OTHER.test(t), 'Ashtavakra Gita': t => /ashtavakra|अष्टावक्र/i.test(t), 'Avadhuta Gita': t => /avadh?uta|अवधूत/i.test(t),
    'Ribhu Gita': t => /ribhu|ऋभु/i.test(t), 'Upanishads': t => /upani[sṣ]h?ad|उपनिषद/i.test(t), 'Ramcharitmanas (Hindi)': t => /ram\s*charit|manas\b|रामचरित|मानस/i.test(t), 'Kabir Vani (Hindi)': t => /kabir|कबीर/i.test(t)
  };
  const ORD = ['पहला|प्रथम|एक', 'दूसरा|द्वितीय|दो', 'तीसरा|तृतीय|तीन', 'चौथा|चतुर्थ|चार', 'पांचवां|पाँचवाँ|पंचम|पांच|पाँच', 'छठा|षष्ठ|छह|छः', 'सातवां|सप्तम|सात', 'आठवां|अष्टम|आठ', 'नौवां|नवम|नौ', 'दसवां|दशम|दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह|पन्द्रह', 'सोलह', 'सत्रह', 'अठारह'];
  const digits = t => String(t).replace(/[०-९]/g, d => '०१२३४५६७८९'.indexOf(d));
  const nums = v => (digits(v.ref).match(/\d+/g) || []).map(Number);
  /** Chapter number that a title states in words or digits, or null. */
  function chapterOf(t) {
    t = digits(t); let m = t.match(/(?:\bchapter|\bch\.?|\badhyay\w*|अध्याय)[\s:.-]*(\d{1,2})\b/i); if (m) return +m[1];
    m = t.match(/अध्याय[\s:.-]*([\u0900-\u097F]+)/); if (m) { const i = ORD.findIndex(o => o.split('|').some(w => m[1] === w || m[1] === w + 'वां' || m[1] === w + 'वाँ')); if (i >= 0) return i + 1; }
    return null;
  }
  const about = (v, t) => (TITLES[v.scripture] || (x => x.toLowerCase().includes(v.scripture.toLowerCase())))(t);
  function books(v, lib) {
    const [ch] = nums(v), out = [];
    for (const b of lib) {
      const whole = b.title + ' ' + b.shelf; let hit = false;
      b.parts.forEach((p, i) => {
        const t = b.title + ' ' + p; if (!about(v, t)) return; const c = chapterOf(p) ?? chapterOf(b.title);
        if (c != null && ch) { hit = true; if (c === ch) out.push({ key: b.key, part: i, title: b.parts.length > 1 ? b.title + ': ' + p : b.title, why: `Same chapter (${ch}), stated in the title`, rank: 0 }); }
      });
      if (!hit && about(v, b.title)) out.push({ key: b.key, title: b.title, why: b.parts.length > 1 ? `About this scripture. ${b.parts.length} parts, chapter not stated` : 'About this scripture', rank: 1 });
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 12);
  }
  const STOP = new Set('that this with from have which their there these those they them then than what when where whom whose will would shall should could into upon unto also only even such being been were your ours thou thee thine hath doth does not and the for but are was his her him who you all'.split(' '));
  const stem = w => w.replace(/(ing|edly|ed|es|s|ly)$/, '');
  const words = t => (String(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]{4,}/g) || []).filter(w => !STOP.has(w)).map(stem);
  const deva = t => (String(t).replace(/[०-९।॥|ऽ]/g, ' ').match(/[\u0900-\u097F]{3,}/g) || []);
  /** Searches timed or plain segments for the verse. Returns the best passage or null. */
  function passage(v, segs, isAbout) {
    const [ch, no] = nums(v); let best = null;
    const keep = r => { if (!best || r.score > best.score) best = r; };
    if (isAbout && ch && no) {
      const re = new RegExp(`(?:chapter|अध्याय)\\s*${ch}\\b[^.]{0,25}?(?:verse|text|shlok\\w*|श्लोक)\\s*${no}\\b|(?:^|[^\\d.:])${ch}\\s*[.:]\\s*${no}(?![\\d.:])`, 'i');
      segs.forEach((s, i) => { if (re.test(digits(s.t))) keep({ i, score: 1, why: `Names verse ${ch}.${no}` }); });
      if (best) return best;
    }
    for (const [get, need, min, why] of [[deva, new Set(deva(v.devanagari)), .55, 'Same Sanskrit or Hindi words'], [words, new Set(words(v.translation)), .6, 'Matching translation']]) {
      if (need.size < 5) continue;
      const span = Math.max(12, need.size * 3), win = []; const seen = new Map(); let have = 0;
      segs.forEach((s, i) => {
        for (const w of get(s.t)) {
          win.push([w, i]); const n = (seen.get(w) || 0) + 1; seen.set(w, n); if (n === 1 && need.has(w)) have++;
          if (win.length > span) { const [o] = win.shift(), k = seen.get(o) - 1; seen.set(o, k); if (k === 0 && need.has(o)) have--; }
        }
        const f = have / need.size; if (f >= min && win.length) keep({ i: win[0][1], end: i, get, need, score: f, why: `${why}: ${Math.round(f * 100)}% of key words` });
      });
    }
    if (!best) return null; // start at the first sentence that really carries the verse
    const own = k => new Set(best.get(segs[k].t).filter(w => best.need.has(w))).size, top = Math.max(...Array.from({ length: best.end - best.i + 1 }, (_, k) => own(best.i + k)));
    while (best.i < best.end && own(best.i) < Math.max(2, top / 3)) best.i++;
    return { i: best.i, score: best.score, why: best.why };
  }
  return { books, passage, about, chapterOf, library() { try { return JSON.parse(localStorage.getItem('libIndex')) || []; } catch { return []; } } };
})();
