/* Нативные плашки «Суперкубок РФБ 3х3» для /gt-overlay.html. Данные — из STATE (state.json) через BS.connect. */
(function () {
  const SC = (window.SC = {});
  const esc = BS.esc;
  const up = (s) => String(s == null ? "" : s).toUpperCase();
  const root = document.getElementById("sc");
  const cells = {};
  const SHIELD = '<svg class="shield" viewBox="0 0 56 64"><path d="M4 2h48v26c0 17-12 28-24 34C16 56 4 45 4 28z" fill="#000"/></svg>';
  const RFB = '<svg class="rfb" viewBox="0 0 100 50"><circle cx="25" cy="25" r="23" fill="none" stroke="#000" stroke-width="3"/><path d="M25 9v32M11 17l28 16M11 33l28-16" stroke="#000" stroke-width="4"/><circle cx="68" cy="25" r="25" fill="#000"/><text x="68" y="31" text-anchor="middle" font-size="16" font-weight="700" fill="#FF6446" font-family="Arial">РФБ</text></svg>';

  function cell(key) {
    if (!cells[key]) {
      const el = document.createElement("section");
      el.className = "scp";
      el.id = key;
      root.append(el);
      cells[key] = {el, html: null, state: "off", after: fit};
    }
    return cells[key];
  }
  const extraSlots = {
    'sc-rosters2': '.c, .num, .st', 'sc-roster1': '.num', 'sc-bug': '.sc, .fl, .s',
    'sc-schedule': '.stage span, .hd .y, .sub span, .band span, .g, .v > *',
    'sc-result': '.ct, .fixture-meta', 'sc-persona': '.nu',
    'sc-groups': '.gh > *, .gl > :not(.r)', 'kb-groups': '.gh > *, .gl > :not(.r)',
    'sc-standings': '.sh span, .sl b', 'sc-timer': '.cc, .tm, .lb, .lb2, .gd',
    'kb-bug': '.sc, .fl, .tm b, .tm em', 'kb-result': '.lb b, .wg strong',
    'kb-schedule': '.m b, .m small', 'kb-rosters2': '.pill b, .pl i',
  };
  // Меряем внутри слота в координатах макета: transform и clip-path анимаций не влияют.
  function fit(el) {
    if (extraSlots[el.id]) el.querySelectorAll(extraSlots[el.id]).forEach((n) => n.classList.add('fit'));
    const nodes = [...el.querySelectorAll('.fit')];
    nodes.forEach((n) => { n.style.fontSize = ''; });
    for (const n of nodes) {
      const text = n.textContent.trim();
      if (!n.clientWidth || !text) continue;
      // цифры никогда не обрезаются многоточием: при нехватке места уменьшаем кегль, а не режем знаки
      const numeric = /^[\d\s.,:;+\-−–—/×x№%]+$/i.test(text);
      n.classList.toggle('nf', numeric);
      const base = parseFloat(getComputedStyle(n).fontSize);
      const multi = getComputedStyle(n).display === '-webkit-box';
      const range = document.createRange();
      range.selectNodeContents(n);
      // ширина текста сравнивается с содержимым бокса (без padding): именно по его краю Chrome рисует «…»;
      // масштаб холста (#sc transform) вычитается через отношение рамки к offsetWidth
      const fits = () => {
        const heightOk = n.scrollHeight <= n.clientHeight + 1;
        if (multi) return n.scrollWidth <= n.clientWidth + 1 && heightOk;
        const cs = getComputedStyle(n);
        const k = n.offsetWidth ? n.getBoundingClientRect().width / n.offsetWidth : 1;
        const avail = n.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        return range.getBoundingClientRect().width / (k || 1) <= avail - 0.75 && heightOk;
      };
      if (fits()) continue;
      const custom = parseFloat(getComputedStyle(n).getPropertyValue('--min-fit'));
      const min = custom || (numeric ? 8 : 14);
      let lo = Math.min(base, min), hi = base;
      n.style.fontSize = lo + 'px';
      if (!fits()) continue; // на минимальном кегле всё равно не влезло — CSS покажет многоточие (кроме цифр)
      while (hi - lo > .25) {
        const mid = (hi + lo) / 2;
        n.style.fontSize = mid + 'px';
        if (fits()) lo = mid; else hi = mid;
      }
      n.style.fontSize = lo + 'px';
    }
  }
  const refitAll = () => Object.values(cells).forEach((c) => { if (c.state === 'on') fit(c.el); });
  if (document.fonts) {
    document.fonts.ready.then(refitAll);
    document.fonts.addEventListener('loadingdone', refitAll);
  }
  function put(key, html) {
    const c = cell(key);
    SC.update(c, html);
    return c;
  }
  function scale() {
    // холст 3840×2160: Browser Source 1920×1080 и 3840×2160 дают тот же кадр; при другом соотношении сторон кадр вписывается целиком
    root.style.transform = "scale(" + Math.min(window.innerWidth / 3840, window.innerHeight / 2160) + ")";
  }
  window.addEventListener("resize", scale);
  scale();
  if (/[?&]still/.test(location.search)) root.classList.add("still");

  const tname = (t) => up(t.short && t.short.length > 2 && t.name.length > 18 ? t.short : t.name);
  function pname(p) { return [p.first, up(p.last)].filter(Boolean).join(" ") || up(p.num); }
  function pnum(a, b) { return (parseInt(a.num) || 999) - (parseInt(b.num) || 999); }
  function clockText(st) {
    if (BS.periodLenMs(st, st.clock.period)) return BS.fmtGame(BS.rem(st.clock.game));
    // 3×3: овертайм идёт без времени (до 2 очков) — вместо часов показываем «ОТ»
    return st.match.mode === "3x3" && st.clock.period > BS.regularPeriods(st) ? "ОТ" : "";
  }

  // ---- 1. вводный титр
  function intro(st, S) {
    const o = S.intro, A = SC.anim(2);
    const kb = BS.graphicsEdition(st) === 'kurchatov';
    const title = kb && o.title === 'СУПЕРКУБОК\nРОССИИ\nПО БАСКЕТБОЛУ\n3Х3' ? 'КУРЧАТОВ БАСКЕТ\nБАСКЕТБОЛ 3×3' : o.title;
    return `<div class="lt" ${A('pop', 0)}><i></i></div><div class="rt" ${A('wr', 1)}><div class="city r fit multiline" ${A('fade', 2, 0, 4)}>${esc(o.city)}</div>${kb ? '' : RFB}<div class="ttl h fit multiline" ${A('fade', 2, 2, 4)}>${esc(title)}</div><div class="tg r fit" ${A('fade', 2, 3, 4)}>${String(o.tags || '').split(';').map((t) => esc(t.trim())).filter(Boolean).join(' · ')}</div><div class="dt h fit" ${A('fade', 2, 3, 4)}>${esc(o.date || st.match.date || '')}</div></div>`;
  }
  // ---- 2. составы двух команд
  function rosters2(st, S) {
    const o = S.rosters, A = SC.anim(1);
    const half = (side, city) => {
      const tm = st.teams[side];
      const rows = (tm.players || []).slice(0, 6);
      return `<div class="half ${side === "home" ? "L" : "R"}" ${A(side === "home" ? "wl" : "wr", 1)}><div class="hd h"><span class="fit" style="flex:1">${esc(tname(tm))}</span><span class="c r">${esc(city)}</span></div>${rows.map((p) => `<div class="li"><span class="r fit" style="flex:1">${esc(pname(p))}</span><span class="num n">${esc(p.num)}</span></div>`).join("")}</div>`;
    };
    return half("home", o.cityHome || st.teams.home.city || "") + half("away", o.cityAway || st.teams.away.city || "") + `<div class="mid" ${A("pop", 0)}><div class="st r fit multiline">${esc(o.stage)}</div><div class="logo"></div></div>`;
  }
  // ---- 3. состав одной команды
  function roster1(st, S) {
    const side = S.rosters.team === "away" ? "away" : "home", A = SC.anim(2);
    const tm = st.teams[side];
    const rows = (tm.players || []).slice(0, 6);
    const cellsHtml = [];
    const half = Math.ceil(rows.length / 2);   // в макете игроки идут колонками: 1–2 слева, 3–4 справа
    for (let i = 0; i < half; i++) {
      for (const p of [rows[i], rows[i + half]]) {
        cellsHtml.push(p ? `<div class="num n">${esc(p.num)}</div><div class="nm r fit">${esc(up(p.last || p.first || ""))}</div>` : "<div></div><div></div>");
      }
    }
    return `<div class="tab h fit" ${A("wu", 2)}>${esc(tname(tm))}</div><div class="tile logo" ${A("pop", 0)}></div><div class="bar" ${A("wr", 1)}></div><div class="grid" ${A("wr", 1)}>${cellsHtml.join("")}</div>`;
  }
  // ---- 4. титр игры
  function bug(st, S, D) {
    const shot = BS.shotVisible(st) ? BS.shotText(st) : "";
    const A = SC.anim(2);
    const row = (side, cls) => {
      const T = D.teams[side];
      return `<div class="row ${cls}" ${A("wr", 1, cls === "a" ? 0 : 1, 2)}><div class="nm h fit">${esc(tname(st.teams[side]))}</div><div class="sc n">${T.score}</div><div class="fl n">${T.fouls}</div></div>`;
    };
    return `<div class="clk n" ${A("wu", 2)}><span class="t">${esc(clockText(st))}</span>${shot !== "" ? `<span class="s">${esc(shot)}</span>` : ""}</div><div class="tile logo" ${A("pop", 0)}></div>${row("home", "a")}${row("away", "b")}${(S.bug.caption || BS.matchSlot(st)) ? `<div class="cap r fit${BS.matchSlot(st) ? ' fixture' : ''}" ${A("wd", 2)}>&nbsp;${esc(S.bug.caption || BS.matchSlot(st))}</div>` : ""}`;
  }
  // ---- 8. персона (судья / комментатор / MVP)
  function persona(st, S) {
    const o = S.persona, A = SC.anim(1);
    return `<div class="tab h fit" ${A("wu", 1)}>${esc(up(o.head))}</div><div class="mn" ${A("wu", 0, 0, 2)}><div class="nm h fit">${esc(o.name)}</div>${o.num !== "" ? `<div class="nu n">${esc(o.num)}</div>` : ""}</div><div class="bt" ${A("wu", 0, 1, 2)}><span class="rl h fit">${esc(o.role)}</span><span class="m r fit">${esc(o.mid)}</span><span class="e r fit">${esc(o.right)}</span></div>`;
  }
  // ---- 11. судейский просмотр
  function refview(st, S) {
    const o = S.refview, A = SC.anim(2);
    const reason = (o.title || '').trim();
    const defaultTitle = 'СУДЕЙСКИЙ ПРОСМОТР';
    return `<div class="review" ${A('wuf', 0)}><div class="logo" ${A('pop', 1)}></div><div class="copy" ${A('fade', 2)}><div class="h ttl-rv">${defaultTitle}</div>${reason && reason.toUpperCase() !== defaultTitle ? `<div class="reason r fit">${esc(reason)}</div>` : ''}</div>${o.photo ? `<img class="review-photo" alt="" src="${esc(o.photo)}" ${A('fade', 1)}>` : ''}</div>`;
  }

  SC.RFB = RFB; SC.fit = fit; SC.cell = cell; SC.put = put; SC.up = up; SC.tname = tname; SC.SHIELD = SHIELD; SC.clockText = clockText;
  SC.simple = {intro, rosters2, roster1, bug, persona, refview};
})();
