// Табло 16:9 (1920×1080) для кортов без бокового экрана. Данные — из общего состояния BS, как на основном табло.
(function () {
  const $ = BS.$;
  const stage = $('#hd');
  BS.fitStage(stage, 1920, 1080);
  const last = { home: null, away: null, fhome: null, faway: null };

  function setText(el, t) { if (el._t === t) return; el._t = t; el.textContent = t; if (window.TFit) TFit.fit(el); }
  // Повторяем подгонку при смене темы (в том числе с уже загруженными шрифтами).
  const refit = () => {
    if (window.TFit) stage.querySelectorAll('.tx').forEach((e) => TFit.fit(e));
  };
  if (document.fonts) {
    document.fonts.addEventListener('loadingdone', refit);
    document.fonts.ready.then(refit);
  }
  let edition;
  function restart(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  function setScore(el, text, animate) {
    const cur = el.querySelector('.cur');
    if (animate) {
      const old = cur.cloneNode(true);
      old.className = 'old';
      el.appendChild(old);
      old.addEventListener('animationend', () => old.remove());
      restart(cur, 'in');
      restart(el, 'flash');
    }
    cur.textContent = text;
    if (window.TFit) TFit.fit(el);   // 1-, 2- и 3-значный счёт ужимается под ширину своей колонки
  }

  BS.connect((st, D) => {
    for (const t of ['home', 'away']) {
      const tm = st.teams[t], T = D.teams[t];
      const sc = $('#sc-' + t), fv = $('#fv-' + t);
      sc.style.setProperty('--c', tm.color || '#fff');
      setText($('#nm-' + t), tm.short || tm.name || '');
      const sval = String(T.score);
      if (last[t] === null || last[t] !== T.score || sc._v !== sval) setScore(sc, sval, last[t] !== null && last[t] !== T.score);
      sc._v = sval;
      last[t] = T.score;
      fv.textContent = T.fouls;
      if (last['f' + t] !== null && last['f' + t] !== T.fouls) restart(fv, 'bump');
      last['f' + t] = T.fouls;
      fv.classList.toggle('b1', T.bonusLevel === 1 && st.match.mode === '3x3');
      fv.classList.toggle('b2', T.bonusLevel === 2);
    }
    const pr = BS.periodShort(st);
    const otLine = st.match.mode === '3x3' && BS.isOT(st) && BS.periodLenMs(st, st.clock.period) <= 0;
    setText($('#lbl-time'), otLine ? '' : st.match.mode === '3x3' ? (BS.isOT(st) ? 'Овертайм' : 'Время') : (BS.isOT(st) ? pr : pr + ' четверть'));
    if (edition !== BS.tabloEdition(st)) {
      edition = BS.tabloEdition(st);
      refit();
    }
  });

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
      for (const e of [sh, $('#lbl-shot'), $('#shot-plate')]) e.classList.toggle('off', !vis);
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
