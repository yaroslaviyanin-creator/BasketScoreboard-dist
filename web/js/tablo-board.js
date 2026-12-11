// Основное табло в новой графике (1408x512). Данные - из общего состояния BS, как в led.html.
(function () {
  const $ = BS.$;
  const stage = $('#board');
  BS.fitStage(stage, 1408, 512);
  const last = { home: null, away: null, fhome: null, faway: null };
  const watch = BS.eventWatcher();

  function setText(el, t) { if (el._t === t) return; el._t = t; el.textContent = t; if (window.TFit) TFit.fit(el); }
  // Шрифты (Fonema-Bold и др.) могут догрузиться после первой подгонки: без пересчёта текст, подогнанный по запасному
  // шрифту, оказывается шире своего окна (так «ОВЕРТАЙМ ДО 2 ОЧКОВ» заходил под цифры счёта).
  if (document.fonts && window.TFit) {
    const refit = () => stage.querySelectorAll('.tx').forEach((e) => { if (e._t !== undefined) TFit.fit(e); });
    document.fonts.addEventListener('loadingdone', refit);
    document.fonts.ready.then(refit);
  }
  function restart(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  // счёт: старая цифра уезжает вверх, новая выезжает снизу, вспышка цветом команды
  function roll(el, text) {
    const cur = el.querySelector('.cur');
    const old = cur.cloneNode(true);
    old.className = 'old';
    el.appendChild(old);
    old.addEventListener('animationend', () => old.remove());
    cur.textContent = text;
    restart(cur, 'in');
    restart(el, 'flash');
  }

  BS.connect((st, D) => {
    for (const t of ['home', 'away']) {
      const tm = st.teams[t], T = D.teams[t];
      const sc = $('#sc-' + t), fv = $('#fv-' + t);
      sc.style.setProperty('--c', tm.color || '#fff');
      setText($('#nm-' + t), tm.short || tm.name || '');
      const sval = String(T.score);
      sc.style.fontSize = sval.length >= 3 ? 'var(--score3, 260px)' : '';   // размер трёхзначного счёта задаёт тема
      if (last[t] === null) sc.querySelector('.cur').textContent = sval;
      else if (last[t] !== T.score) roll(sc, sval);
      last[t] = T.score;
      fv.textContent = T.fouls;
      if (last['f' + t] !== null && last['f' + t] !== T.fouls) restart(fv, 'bump');
      last['f' + t] = T.fouls;
      fv.classList.toggle('b1', T.bonusLevel === 1 && st.match.mode === '3x3');
      fv.classList.toggle('b2', T.bonusLevel === 2);
    }
    const pr = BS.periodShort(st);
    const otLine = st.match.mode === '3x3' && BS.isOT(st) && BS.periodLenMs(st, st.clock.period) <= 0;
    $('#lbl-time').textContent = otLine ? '' : st.match.mode === '3x3' ? (BS.isOT(st) ? 'Овертайм' : 'Время') : (BS.isOT(st) ? pr : pr + ' четверть');
    watch(st, (ev) => onEvent(st, ev));
  });

  function onEvent(st, ev) {
    if (st.settings.led && st.settings.led.anim === false) return;
    const tm = st.teams[ev.team];
    if (!tm) return;
    const fx = $('#fx');
    if (ev.kind === 'shot' && ev.made) {
      const p = ev.player ? BS.player(st, ev.team, ev.player) : null;
      const el = document.createElement('div');
      el.className = 'pop ' + ev.team + ' p' + ev.pts;
      el.style.setProperty('--c', tm.color || '#fff');
      el.innerHTML = `<div class='plus'>+${ev.pts}</div>` + (p ? `<div class='who'>${BS.esc(p.num)} ${BS.esc(BS.pname(p))}</div>` : '');
      fx.appendChild(el);
      setTimeout(() => el.remove(), 2600);
    } else if (ev.kind === 'timeout') {
      const el = document.createElement('div');
      el.className = 'tobanner';
      el.style.setProperty('--c', tm.color || '#333');
      el.innerHTML = `<div class='k'>ТАЙМ-АУТ</div><div class='t'>${BS.esc(tm.name)}</div>`;
      fx.appendChild(el);
      setTimeout(() => el.remove(), 4000);
    }
  }

  (function loop() {
    const st = BS.state;
    if (st) {
      const untimed = BS.periodLenMs(st, st.clock.period) <= 0;
      const gr = BS.rem(st.clock.game);
      const c = $('#clock');
      const otLine = untimed && st.match.mode === '3x3' && BS.isOT(st);
      c.classList.toggle('ot', otLine);
      setText(c, otLine ? 'ОВЕРТАЙМ ДО 2 ОЧКОВ' : untimed ? (st.match.mode === '3x3' && BS.derived && BS.derived.m3 ? 'ДО ' + BS.derived.m3.targetScore : '') : BS.fmtGame(gr));
      c.classList.toggle('last', !untimed && gr < 60000 && gr > 0);
      c.classList.toggle('stopped', !st.clock.game.running);
      const vis = !(st.settings.led && st.settings.led.showShot === false) && BS.shotVisible(st);
      const sr = BS.shotMs(st);
      const sh = $('#shot');
      setText(sh, vis ? BS.shotText(st) : '');
      for (const e of [sh, $('#lbl-shot'), $('#plate')]) e.classList.toggle('off', !vis);
      sh.classList.toggle('zero', vis && sr <= 0);
      sh.classList.toggle('low', vis && sr > 0 && sr < 5000);
    }
    requestAnimationFrame(loop);
  })();

  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
  });
  let hintT;
  document.addEventListener('mousemove', () => { document.body.classList.add('showhint'); clearTimeout(hintT); hintT = setTimeout(() => document.body.classList.remove('showhint'), 2000); });
})();
