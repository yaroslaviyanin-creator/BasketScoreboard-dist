// Боковое табло в новой графике (1280x256): сцены по событиям журнала. Очередь не даёт сценам перекрывать друг друга.
(function () {
  const $ = BS.$;
  const stage = $('#side');
  BS.fitStage(stage, 1280, 256);
  const watch = BS.eventWatcher();
  const queue = [];
  const loops = { cup: $('#loop-cup'), super: $('#loop-super') };
  const videos = Object.values(loops), backdrop = $('#idle');
  let active = null, phase = 'idle', sceneTimer, hold = false, edition = 'cup', seek = new Map();
  const canShow = (v) => !v.seeking && v.readyState >= 2;

  function showLoop() {
    const video = loops[edition];
    if (!canShow(video)) return;
    for (const v of videos) v.classList.toggle('on-top', v === video);
    delete backdrop.dataset.poster;
  }
  function resumeLoops() {
    if (phase === 'covered' || phase === 'preparing') return;
    for (const v of videos) if (v.paused) v.play().catch(() => {});
  }
  // Вызывается только после полного IN; в этот момент видео уже не видно за сценой.
  function rewind(v) {
    v.pause();
    if (!v.seeking && v.currentTime === 0 && canShow(v)) return Promise.resolve(true);
    return new Promise(resolve => {
      let timer;
      function finish(ok) {
        clearTimeout(timer);
        v.removeEventListener('seeked', ready);
        v.removeEventListener('loadeddata', ready);
        resolve(ok);
      }
      function ready() { if (canShow(v) && v.currentTime <= .025) finish(true); }
      v.addEventListener('seeked', ready);
      v.addEventListener('loadeddata', ready);
      timer = setTimeout(() => finish(false), 1500);
      try { v.currentTime = 0; ready(); } catch (_) { finish(false); }
    });
  }
  for (const v of Object.values(loops)) v.addEventListener('playing', showLoop);
  window.addEventListener('focus', resumeLoops);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeLoops(); });
  resumeLoops();

  function setHold(on) {
    if (on === hold) return;
    hold = on;
    if (on) {
      queue.length = 0;
      if (phase === 'covered') leave();
    }
  }

  // Фото с прозрачным фоном (PNG-вырезка) и обычное прямоугольное ложатся по-разному (см. tablo-side.css): по альфе рамки в 16×16.
  window.__ph = function (img) {
    let cut = false;
    try {
      const w = 16, h = 16, c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      let n = 0, clear = 0;
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
        if (i && j && i < w - 1 && j < h - 1) continue;
        n++; if (d[(j * w + i) * 4 + 3] < 200) clear++;
      }
      cut = clear / n > .25;
    } catch (e) { /* не читается — считаем обычным фото */ }
    img.classList.add(cut ? 'cut' : 'rect');
  };

  // номер-заглушка показываем только если фото нет (иначе он просвечивает сквозь вырез у игрока); noIni - не показывать вообще
  function photoHtml(p, noIni, logo) {
    // содержимое лежит в .pin: именно он едет при входе/выходе внутри окна .photo (overflow: hidden)
    const pin = (html) => `<div class='pin'>${html}</div>`;
    if (p && p.photo) return pin(`<img src='${BS.esc(p.photo)}' alt='' onload="__ph(this)" onerror="this.remove()">`);
    if (noIni) return '';
    // заглушка: логотип команды (если есть) и номер игрока на подложке цвета сцены
    return pin(`<div class='stub'>${logo ? `<img class='tl' src='${BS.esc(logo)}' alt='' onerror="this.remove()">` : ''}<b>${BS.esc(p ? p.num : '')}</b></div>`);
  }
  function twoLines(p, fallback) {
    if (!p) return `<span>${BS.esc(fallback || '')}</span>`;
    const first = p.first || '', last = p.last || '';
    if (first && last) return `<span>${BS.esc(first)}</span><span>${BS.esc(last)}</span>`;
    return `<span>${BS.esc(BS.pname(p))}</span>`;
  }
  const two = (n) => String(Math.max(0, n | 0)).padStart(2, '0');

  if (document.fonts && window.TFit) {
    document.fonts.addEventListener('loadingdone', () => { if (active) TFit.all(active); });
  }

  // Конец шторки сцены (clip-path на корне); запасной таймер срабатывает, если transitionend не придёт.
  function afterFade(el, done, fallbackMs) {
    let over = false;
    const end = (ev) => { if (ev.target === el && ev.propertyName === 'clip-path') finish(); };
    const fallback = setTimeout(finish, fallbackMs);
    function finish() { if (over) return; over = true; clearTimeout(fallback); el.removeEventListener('transitionend', end); done(); }
    el.addEventListener('transitionend', end);
  }
  const QUICK_MS = 1800;   // если следом ждёт другое событие, сцена держится не дольше этого
  let shownAt = 0, shownMs = 0;
  const holdFor = () => Math.max(0, (queue.length ? Math.min(shownMs, QUICK_MS) : shownMs) - (performance.now() - shownAt));
  function enqueue(job) {
    queue.push(job);
    if (queue.length > 3) queue.shift();
    if (!active) next();
    else if (phase === 'covered' && !hold) { clearTimeout(sceneTimer); sceneTimer = setTimeout(leave, holdFor()); }   // серия событий: не залипаем на старой сцене
  }
  function next() {
    const job = hold ? null : queue.shift();
    if (!job) return;
    const el = active = job.build();
    shownAt = performance.now(); shownMs = job.ms;
    phase = 'entering';
    if (window.TFit) { TFit.all(el); el.querySelectorAll('.tx.fit').forEach(TFit.fit); }   // крупный счёт «+NN» ужимается под ширину своей зоны
    el.classList.add('is-mounted');
    void getComputedStyle(el).clipPath;   // фиксируем стартовую шторку, иначе IN не анимируется
    afterFade(el, () => {
      phase = 'covered';   // шторка закрыла экран: видео не видно, можно ставить на паузу и в 0:00
      seek = new Map(videos.map(v => [v, rewind(v)]));
      if (hold) leave();
      else sceneTimer = setTimeout(leave, holdFor());
    }, 480);
    el.classList.add('is-visible');
  }
  async function leave() {
    if (phase !== 'covered') return;
    clearTimeout(sceneTimer);
    phase = 'preparing';
    let v;
    do { v = loops[edition]; await seek.get(v); } while (v !== loops[edition]);
    // Аварийный постер закрывает задержавшийся декодер, не скрывая само видео.
    if (canShow(v)) showLoop(); else backdrop.dataset.poster = edition;
    phase = 'leaving';
    resumeLoops();
    const el = active;
    afterFade(el, () => {
      el.classList.remove('is-mounted', 'is-visible', 'is-leaving');
      active = null;
      phase = 'idle';
      next();
    }, 560);
    el.classList.add('is-leaving');
  }

  // ---- сцены
  function scenePoints(st, ev, p) {
    const el = $('#s-pts'), T = BS.derived.teams[ev.team];
    const L = p ? T.players[p.id] : null;
    el.querySelector('.photo').innerHTML = photoHtml(p, false, st.teams[ev.team].logo);
    el.querySelector('.plus').textContent = '+' + two(ev.pts);
    el.querySelector('.pl-num').textContent = p ? p.num : '';
    el.querySelector('.pl-name').innerHTML = twoLines(p, st.teams[ev.team].name);
    el.querySelector('.pl-val').textContent = L ? two(L.pts) : two(T.score);
    return el;
  }
  function sceneStats(st, ev, p) {
    const el = $('#s-st'), T = BS.derived.teams[ev.team];
    const L = p ? T.players[p.id] : null;
    el.querySelector('.photo').innerHTML = photoHtml(p, false, st.teams[ev.team].logo);
    el.querySelector('.num').textContent = p ? p.num : '';
    el.querySelector('.name').innerHTML = twoLines(p, st.teams[ev.team].name);
    const v = L ? { pf: L.pf, tf: L.tf, uf: L.uf - L.df, df: L.df } : { pf: 0, tf: 0, uf: 0, df: 0 };
    el.querySelectorAll('.vl').forEach((e) => { e.textContent = two(v[e.dataset.k]); });
    return el;
  }
  function sceneSub(x) {
    const el = $('#s-sub'), ph = el.querySelectorAll('.photo');
    ph[0].innerHTML = x.out ? photoHtml(x.out, true) : '';
    ph[1].innerHTML = x.in ? photoHtml(x.in, true) : '';
    el.querySelector('.l-num').textContent = x.out ? x.out.num : '';
    el.querySelector('.l-name').innerHTML = twoLines(x.out, '');
    el.querySelector('.r-num').textContent = x.in ? x.in.num : '';
    el.querySelector('.r-name').innerHTML = twoLines(x.in, '');
    return el;
  }

  function onEvent(st, ev) {
    const s = st.settings;
    if (s.sideLedEnabled === false || s.sideLedHold) return;
    const tm = st.teams[ev.team];
    if (!tm) return;
    const p = ev.player ? BS.player(st, ev.team, ev.player) : null;
    const ms = s.sideLedEventDurationMs || 4000;
    if (ev.kind === 'shot' && ev.made && s.sideLedShowPoints !== false) {
      enqueue({ ms, build: () => scenePoints(st, ev, p) });
    } else if (ev.kind === 'foul' && s.sideLedShowFouls !== false && p) {
      enqueue({ ms, build: () => sceneStats(st, ev, p) });
    } else if (ev.kind === 'sub' && s.sideLedShowSubs !== false && ev.by !== 'system') {
      if (ev.playerIn != null) {   // объединённая замена: одно событие
        const x = { out: p, in: BS.player(st, ev.team, ev.playerIn) };
        enqueue({ ms, build: () => sceneSub(x) });
        return;
      }
      // одиночный уход или выход без замены плашку не показывает
    }
  }

  BS.connect((st, D) => {
    const off = st.settings.sideLedEnabled === false;
    $('#side-off').hidden = !off;
    const ed = BS.tabloEdition(st);
    if (ed !== edition) { edition = ed; showLoop(); resumeLoops(); }
    setHold(off || !!st.settings.sideLedHold);
    watch(st, (ev) => onEvent(st, ev));
  });

  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
  });
  let hintT;
  document.addEventListener('mousemove', () => { document.body.classList.add('showhint'); clearTimeout(hintT); hintT = setTimeout(() => document.body.classList.remove('showhint'), 2000); });
})();
