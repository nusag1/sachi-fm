// 幸FM のプレイヤー。回の一覧は index.html の #data に publish.py が入れる
(() => {
  const $ = id => document.getElementById(id);
  const EPS = JSON.parse($('data').textContent);
  const a = $('a');
  const KEY = 'sachifm-player';
  const RATES = [1, 1.25, 1.5, 1.75, 2];
  const FILTERS = [['all', 'ぜんぶ'], ['news', 'ニュース'], ['quiz', '基本情報'], ['word', 'ことば']];
  const kind = name => /ニュース/.test(name) ? 'news' : /基本情報/.test(name) ? 'quiz' : /ことば/.test(name) ? 'word' : 'etc';

  let st = { rate: 1, filter: 'all', auto: false, pos: {}, done: {}, last: '' };
  try { st = Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  if (!RATES.includes(st.rate)) st.rate = 1;
  if (!FILTERS.some(f => f[0] === st.filter)) st.filter = 'all';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

  let ep = null;       // いまの回
  let chs = [];        // いまの回の話題 [{name, start, end, kind}]
  let want = null;     // 音声を読みこむ前に決めた再生位置（読みこめたら合わせる）
  let drag = false, lastSaved = 0, shown = -1;

  const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const dur = () => (isFinite(a.duration) && a.duration > 0 && want === null) ? a.duration : ep.seconds;
  const pos = () => want !== null ? want : a.currentTime;
  const chAt = t => { let k = -1; chs.forEach((c, i) => { if (t >= c.start - 0.05) k = i; }); return k; };
  const has = f => f === 'all' || chs.some(c => c.kind === f);
  const filter = () => has(st.filter) ? st.filter : 'all';   // その回に無い種類なら、ぜんぶ聞く
  const wanted = c => filter() === 'all' || c.kind === filter();

  function say(text) { $('msg').textContent = text || ''; $('msg').hidden = !text; }

  function remember(force) {
    if (!ep) return;
    const now = Date.now();
    if (!force && now - lastSaved < 4000) return;
    lastSaved = now;
    const t = pos();
    if (t > 3) st.pos[ep.date] = Math.round(t); else delete st.pos[ep.date];
    st.last = ep.date;
    save();
  }

  function seek(t) {
    t = Math.max(0, Math.min(t, dur() - 0.5));
    if (a.readyState >= 1 && want === null) a.currentTime = t; else want = t;
    remember(true); draw();
  }

  function load(e) {
    if (ep) remember(true);
    a.pause();
    ep = e;
    const s = e.starts || [];
    chs = s.length === (e.chapters || []).length ? e.chapters.map((name, i) => ({ name, start: s[i], end: i + 1 < s.length ? s[i + 1] : Infinity, kind: kind(name) })) : [];
    want = st.pos[e.date] || 0;
    a.src = e.url;
    st.last = e.date; save(); say(''); shown = -1;
    $('title').textContent = e.title;
    $('seek').max = e.seconds;
    $('ticks').replaceChildren(...chs.slice(1).map(c => { const d = document.createElement('div'); d.className = 'tick'; d.style.left = c.start / e.seconds * 100 + '%'; return d; }));
    $('ch').replaceChildren(...chs.map(c => {
      const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('span'), n = document.createElement('span');
      b.type = 'button'; t.className = 't'; t.textContent = fmt(c.start); n.textContent = c.name;
      b.append(t, n); li.append(b);
      b.onclick = () => { if (!wanted(c)) setFilter('all'); seek(c.start); play(); };
      return li;
    }));
    const box = $('srcBody'); box.replaceChildren();
    const ul = document.createElement('ul');
    (e.sources || []).forEach(x => { const li = document.createElement('li'), l = document.createElement('a'); l.href = x.url; l.textContent = x.title; l.target = '_blank'; l.rel = 'noopener'; li.append(l); ul.append(li); });
    const cr = document.createElement('p'); cr.textContent = e.credit || '';
    box.append(ul, cr);
    drawFilters(); list(); draw(); meta();
  }

  function play() {
    say('');
    if (st.done[ep.date] && pos() >= dur() - 3) seek(0);
    skipUnwanted();
    const p = a.play();
    if (p) p.catch(err => { if (err.name !== 'AbortError') say('音声を読みこめませんでした。電波を確かめて、もう一度押してください。'); });
  }

  // 「聞く所」をしぼっているとき、ほかの話題をとばす
  function skipUnwanted() {
    if (!chs.length || filter() === 'all') return false;
    const i = Math.max(0, chAt(pos()));
    if (wanted(chs[i])) return false;
    const n = chs.findIndex((c, k) => k > i && wanted(c));
    if (n >= 0) { seek(chs[n].start); return true; }
    if (a.paused) { seek(chs.find(wanted).start); return true; }   // 終わりの方で押したら、はじめの該当する話題から
    finish(); return true;
  }

  function finish() {
    a.pause();
    st.done[ep.date] = 1; delete st.pos[ep.date]; save();
    const i = EPS.indexOf(ep);
    if (st.auto && EPS[i + 1]) {
      ep = null; load(EPS[i + 1]);
      want = 0; play();
    } else {
      if (a.readyState >= 1) a.currentTime = 0;
      want = a.readyState >= 1 ? null : 0;
      draw(); list();
    }
  }

  function step(d) {
    if (!chs.length) return seek(pos() + (d > 0 ? 30 : -15));
    const t = pos(), i = Math.max(0, chAt(t));
    if (d < 0) {
      if (wanted(chs[i]) && t - chs[i].start > 4) return seek(chs[i].start);
      for (let k = i - 1; k >= 0; k--) if (wanted(chs[k])) return seek(chs[k].start);
      return seek(wanted(chs[i]) ? chs[i].start : t);
    }
    for (let k = i + 1; k < chs.length; k++) if (wanted(chs[k])) return seek(chs[k].start);
  }

  function draw() {
    if (!ep) return;
    const t = pos(), d = dur(), pc = Math.min(100, t / d * 100) + '%';
    if (!drag) { $('seek').value = t; $('fill').style.width = pc; $('needle').style.left = pc; $('cur').textContent = fmt(t); }
    $('seek').setAttribute('aria-valuetext', fmt(t));
    $('left').textContent = 'のこり ' + fmt((d - t) / st.rate) + (st.rate === 1 ? '' : '（' + st.rate + '倍で）');
    const i = chAt(t);
    if (i !== shown) {
      shown = i;
      $('now').textContent = i >= 0 ? chs[i].name : '';
      [...$('ch').querySelectorAll('button')].forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      meta();
    }
  }

  function drawFilters() {
    [...$('filters').children].forEach((b, i) => { const f = FILTERS[i][0]; b.disabled = !has(f); b.setAttribute('aria-pressed', filter() === f); });
    [...$('ch').querySelectorAll('button')].forEach((b, i) => b.classList.toggle('off', !wanted(chs[i])));
  }
  function setFilter(f) { st.filter = f; save(); drawFilters(); }

  function drawRates() { [...$('rates').children].forEach((b, i) => b.setAttribute('aria-pressed', RATES[i] === st.rate)); }
  function applyRate() { a.defaultPlaybackRate = st.rate; a.playbackRate = st.rate; }

  function list() {
    $('eps').replaceChildren(...EPS.map(e => {
      const li = document.createElement('li'), b = document.createElement('button');
      const d = document.createElement('span'), s = document.createElement('span'), x = document.createElement('span');
      b.type = 'button'; d.className = 'd'; s.className = 'st'; x.className = 's';
      d.textContent = e.title; x.textContent = e.summary;
      const p = st.pos[e.date];
      s.textContent = p ? 'のこり ' + Math.max(1, Math.round((e.seconds - p) / 60)) + '分' : st.done[e.date] ? '聞いた' : Math.round(e.seconds / 60) + '分';
      if (e === ep) b.setAttribute('aria-current', 'true');
      b.append(d, s, x); li.append(b);
      b.onclick = () => { if (e !== ep) load(e); play(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
      return li;
    }));
  }

  // ロック画面・イヤホン
  const ms = navigator.mediaSession;
  function meta() {
    if (!ms || !ep || !window.MediaMetadata) return;
    const i = chAt(pos());
    ms.metadata = new MediaMetadata({ title: i > 0 ? chs[i].name : ep.title, artist: '幸FM', album: ep.title, artwork: [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
  }
  function msPos() { if (ms && ms.setPositionState && want === null && isFinite(a.duration) && a.duration > 0) try { ms.setPositionState({ duration: a.duration, playbackRate: a.playbackRate || 1, position: Math.min(a.currentTime, a.duration) }); } catch (e) {} }
  if (ms) {
    const on = (k, f) => { try { ms.setActionHandler(k, f); } catch (e) {} };
    on('play', play); on('pause', () => a.pause());
    // iPhone は「前/次」と「秒とばし」を片方しか出せないので、秒とばしにする
    on('seekbackward', () => seek(pos() - 15)); on('seekforward', () => seek(pos() + 30));
    on('seekto', d => { if (d.seekTime != null) seek(d.seekTime); });
  }

  a.addEventListener('loadedmetadata', () => { applyRate(); if (want !== null) { const t = want; want = null; if (t > 0) a.currentTime = t; } draw(); msPos(); });
  a.addEventListener('timeupdate', () => { if (want !== null) return; if (!a.paused && !drag) skipUnwanted(); draw(); if (!a.paused) remember(); });
  a.addEventListener('seeked', () => { draw(); msPos(); });
  a.addEventListener('ratechange', msPos);
  a.addEventListener('ended', finish);
  a.addEventListener('error', () => { if (a.src && ep) say('音声を読みこめませんでした。電波を確かめて、もう一度押してください。'); });
  const icon = () => { const on = !a.paused; $('icon').setAttribute('d', on ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4v16l13-8z'); $('play').setAttribute('aria-label', on ? '止める' : '再生'); if (ms) ms.playbackState = on ? 'playing' : 'paused'; };
  a.addEventListener('play', () => { applyRate(); icon(); });
  a.addEventListener('pause', () => { icon(); if (ep && !a.ended && want === null) { remember(true); list(); } });
  addEventListener('pagehide', () => { if (ep && want === null && a.currentTime > 0) remember(true); });

  const chip = (box, text, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = f; $(box).append(b); };
  RATES.forEach(r => chip('rates', r.toFixed(r * 2 % 1 ? 2 : 1), () => { st.rate = r; save(); applyRate(); drawRates(); draw(); }));
  FILTERS.forEach(([f, n]) => chip('filters', n, () => { setFilter(f); if (!a.paused) skipUnwanted(); }));
  $('auto').onclick = () => { st.auto = !st.auto; save(); $('auto').setAttribute('aria-pressed', st.auto); };
  $('auto').setAttribute('aria-pressed', !!st.auto);
  $('play').onclick = () => a.paused ? play() : a.pause();
  $('back').onclick = () => seek(pos() - 15);
  $('fwd').onclick = () => seek(pos() + 30);
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('seek').oninput = () => { drag = true; const v = +$('seek').value, pc = v / dur() * 100 + '%'; $('fill').style.width = pc; $('needle').style.left = pc; $('cur').textContent = fmt(v); };
  $('seek').onchange = () => { drag = false; seek(+$('seek').value); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('feed').value); $('copy').textContent = 'コピーしました'; } catch (e) { $('feed').select(); } };

  drawRates();
  if (EPS.length) {
    // 途中まで聞いた回があれば、その続きから。なければ新しい回
    const last = EPS.find(e => e.date === st.last && st.pos[e.date]);
    load(last || EPS[0]);
    if (last && last !== EPS[0] && !st.pos[EPS[0].date] && !st.done[EPS[0].date]) say('新しい回が出ています（下の一覧のいちばん上）。いまは前の続きを開いています。');
  }
})();
