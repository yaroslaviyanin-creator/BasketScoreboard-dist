/* Плашки трансляции: отрисовка по состоянию и анимации событий. */
(function () {
  const P = (window.Plates = {});
  const $ = (s) => document.querySelector(s);
  const esc = BS.esc;
  const cache = {};

  function setHTML(el, html) {
    if (cache[el.id] !== html) {
      el.innerHTML = html;
      cache[el.id] = html;
    }
  }
  function show(el, on) {
    el.classList.toggle("show", !!on);
  }

  function photo(p, color, cls) {
    if (p && p.photo) return `<div class="ph ${cls || ""}"><img src="${esc(p.photo)}" alt=""></div>`;
    return `<div class="ph noimg ${cls || ""}" style="--c:${color}"><span>${esc(p ? p.num : "")}</span></div>`;
  }
  function logo(tm, cls) {
    return tm.logo ? `<img class="${cls || "lg"}" src="${esc(tm.logo)}" alt="">` : `<span class="${cls || "lg"} nologo" style="--c:${tm.color}">${esc((tm.short || tm.name || "").slice(0, 3))}</span>`;
  }

  // ---------------------------------------------------------------- верхний счёт
  const lastScore = { home: null, away: null };
  function renderBug(st, D) {
    const g = st.graphics;
    show($("#bug"), g.scorebug);
    $("#bug").classList.toggle("m3x3", st.match.mode === "3x3");
    for (const t of ["home", "away"]) {
      const tm = st.teams[t], T = D.teams[t];
      const box = document.querySelector(`#bug .bt.${t}`);
      box.style.setProperty("--c", tm.color);
      box.style.setProperty("--c2", tm.color2 || "#fff");
      const lg = box.querySelector(".logo");
      if (tm.logo) { if (lg.getAttribute("src") !== tm.logo) lg.src = tm.logo; lg.style.display = ""; }
      else lg.style.display = "none";
      box.querySelector(".tn").textContent = tm.short || tm.name;
      const sc = box.querySelector(".sc");
      if (lastScore[t] !== null && lastScore[t] !== T.score) {
        sc.classList.remove("bump");
        void sc.offsetWidth;
        sc.classList.add("bump");
      }
      lastScore[t] = T.score;
      sc.textContent = T.score;
      const fl = box.querySelector(".fl");
      fl.textContent = T.bonus ? "БОНУС" : "ФОЛЫ " + T.fouls;
      fl.classList.toggle("bonus", T.bonus);
      const total = st.match.mode === "3x3" ? 1 : st.clock.period <= 2 ? 2 : st.clock.period <= 4 ? 3 : 1;
      box.querySelector(".tos").innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i < T.timeoutsLeft ? "on" : ""}"></i>`).join("");
    }
    $("#bug .per").textContent = st.match.mode === "3x3" ? (BS.isOT(st) ? "ОТ" : "ДО " + st.match.scoreLimit) : BS.periodShort(st) + (BS.isOT(st) ? "" : "Ч");
  }

  P.tick = function (st) {
    const untimed = BS.periodLenMs(st, st.clock.period) <= 0;
    const gr = BS.rem(st.clock.game);
    const gt = $("#bug .gt");
    if (gt) {
      gt.textContent = untimed ? "" : BS.fmtGame(gr);
      gt.classList.toggle("last", !untimed && gr < 60000);
    }
    const sh = $("#bug .bshot");
    if (sh) {
      const vis = BS.shotVisible(st);
      const sr = BS.shotMs(st);
      sh.classList.toggle("off", !vis);
      sh.classList.toggle("zero", vis && sr <= 0);
      sh.classList.toggle("low", vis && sr > 0 && sr < 5000);
      sh.firstElementChild.textContent = vis ? BS.shotText(st) : "";
    }
  };

  // ---------------------------------------------------------------- анимации событий
  P.onEvent = function (st, D, ev) {
    const g = st.graphics;
    if (!g.scorebug) return;
    const box = document.querySelector(`#bug .bt.${ev.team} .pops`);
    if (!box) return;
    const p = ev.player ? BS.player(st, ev.team, ev.player) : null;
    if (ev.kind === "shot" && ev.made && g.autoScore) {
      const L = p ? D.teams[ev.team].players[p.id] : null;
      const burst = document.createElement("div");
      burst.className = "burst p" + ev.pts;
      burst.textContent = "+" + ev.pts;
      document.querySelector(`#bug .bt.${ev.team}`).appendChild(burst);
      setTimeout(() => burst.remove(), 1600);
      if (p) {
        pop(box, `<span class="pn">${esc(p.num)}</span><span class="pnm">${esc(BS.pname(p))}</span><span class="pv">+${ev.pts}</span>${L ? `<span class="pt">${L.pts} очк.</span>` : ""}`, "score");
      }
    } else if (ev.kind === "foul" && g.autoFoul && p) {
      const L = D.teams[ev.team].players[p.id];
      const lbl = { P: "ФОЛ", T: "ТЕХНИЧЕСКИЙ", U: "НЕСПОРТИВНЫЙ", D: "ДИСКВАЛИФИКАЦИЯ" }[ev.ftype || "P"];
      pop(box, `<span class="pk">${lbl}</span><span class="pn">${esc(p.num)}</span><span class="pnm">${esc(BS.pname(p))}</span><span class="pt">${L ? L.pf + "-й" : ""}</span>`, "foul");
    } else if (ev.kind === "timeout") {
      pop(box, `<span class="pk">ТАЙМ-АУТ</span>`, "foul");
    }
  };
  function pop(box, html, cls) {
    box.querySelectorAll(".pop").forEach((x) => x.classList.add("gone"));
    const el = document.createElement("div");
    el.className = "pop " + cls;
    el.innerHTML = html;
    box.appendChild(el);
    const bt = box.parentElement;
    bt.classList.add("popping");
    clearTimeout(bt._pt);
    bt._pt = setTimeout(() => bt.classList.remove("popping"), 4300);
    setTimeout(() => el.classList.add("gone"), 3800);
    setTimeout(() => el.remove(), 4600);
  }

  // ---------------------------------------------------------------- карточка игрока
  function renderCard(st, D) {
    const c = st.graphics.card;
    const el = $("#card");
    const p = c.player ? BS.player(st, c.team, c.player) : null;
    show(el, c.on && p);
    if (!p) return;
    const tm = st.teams[c.team];
    const L = D.teams[c.team].players[p.id] || BS.emptyLine();
    const fg = BS.fgOf(L, st.match.mode);
    const info = [p.pos, p.height ? p.height + " см" : "", p.birth].filter(Boolean).join(" · ");
    el.style.setProperty("--c", tm.color);
    setHTML(el, `
      ${photo(p, tm.color)}
      <div class="body">
        <div class="top">${logo(tm, "lg sm")}<span class="team">${esc(tm.name)}</span>${info ? `<span class="info">${esc(info)}</span>` : ""}</div>
        <div class="name"><span class="num">${esc(p.num)}</span><span class="first">${esc(p.first || "")}</span> <span class="last">${esc(p.last || "")}</span></div>
        <div class="stats">
          <div><b>${L.pts}</b><span>очки</span></div>
          <div><b>${BS.reb(L)}</b><span>подборы</span></div>
          <div><b>${L.ast}</b><span>передачи</span></div>
          <div><b>${fg.m}/${fg.a}</b><span>с игры</span></div>
          <div><b>${L.stl}</b><span>перехваты</span></div>
          <div><b>${L.pf}</b><span>фолы</span></div>
        </div>
      </div>`);
  }

  function renderTimeout(st, D) {
    const o = st.graphics.timeout, el = $("#timeout");
    show(el, o.on);
    if (!o.on) return;
    const tm = st.teams[o.team], T = D.teams[o.team];
    el.style.setProperty("--c", tm.color);
    setHTML(el, `${logo(tm)}<div class="body"><div class="k">ТАЙМ-АУТ</div><div class="tn">${esc(tm.name)}</div></div><div class="left">осталось<br><b>${T.timeoutsLeft}</b></div>`);
  }

  function renderTitle(st) {
    const o = st.graphics.title, el = $("#title");
    show(el, o.on && (o.line1 || o.line2));
    setHTML(el, `<div class="l1">${esc(o.line1 || "")}</div>${o.line2 ? `<div class="l2">${esc(o.line2)}</div>` : ""}`);
  }

  // ---------------------------------------------------------------- состав
  function renderLineup(st, D) {
    const o = st.graphics.lineup, el = $("#lineup");
    show(el, o.on);
    if (!o.on) return;
    const tm = st.teams[o.team], T = D.teams[o.team];
    el.style.setProperty("--c", tm.color);
    const players = (tm.players || []).slice().sort((a, b) => (parseInt(a.num) || 999) - (parseInt(b.num) || 999));
    let html = `<div class="hd">${logo(tm)}<div><div class="k">${o.mode === "court" ? "НА ПЛОЩАДКЕ" : o.mode === "start" ? "СТАРТОВЫЙ СОСТАВ" : "СОСТАВ КОМАНДЫ"}</div><div class="tn">${esc(tm.name)}</div></div></div>`;
    if (o.mode === "full") {
      html += `<div class="list">${players.map((p) => `<div class="li"><span class="num">${esc(p.num)}</span><span class="nm">${esc(BS.pname(p, true))}</span><span class="pos">${esc(p.pos || "")}</span><span class="ht">${p.height ? esc(p.height) : ""}</span></div>`).join("")}</div>`;
    } else {
      let five = o.mode === "court" ? players.filter((p) => T.players[p.id] && T.players[p.id].onCourt) : players.filter((p) => p.starter);
      if (!five.length) five = players.filter((p) => p.starter);
      html += `<div class="five n${five.length}">${five.map((p) => `<div class="pc">${photo(p, tm.color)}<div class="cap"><span class="num">${esc(p.num)}</span><span class="first">${esc(p.first || "")}</span><span class="last">${esc(p.last || "")}</span><span class="pos">${esc([p.pos, p.height ? p.height + " см" : ""].filter(Boolean).join(" · "))}</span></div></div>`).join("")}</div>`;
    }
    if (tm.coach) html += `<div class="coach">Главный тренер: <b>${esc(tm.coach)}</b></div>`;
    setHTML(el, html);
  }

  // ---------------------------------------------------------------- сравнение команд
  function renderCompare(st, D) {
    const el = $("#compare");
    show(el, st.graphics.compare);
    if (!st.graphics.compare) return;
    const h = D.teams.home.line, a = D.teams.away.line, m = st.match.mode;
    const fh = BS.fgOf(h, m), fa = BS.fgOf(a, m);
    const big = m === "3x3" ? "p2" : "p3";
    const rows = [
      ["Очки", D.teams.home.score, D.teams.away.score],
      ["С игры", fh.pct, fa.pct, "%", `${fh.m}/${fh.a}`, `${fa.m}/${fa.a}`],
      [m === "3x3" ? "2-очковые" : "3-очковые", pc(h, big), pc(a, big), "%", `${h[big + "_m"]}/${h[big + "_a"]}`, `${a[big + "_m"]}/${a[big + "_a"]}`],
      ["Штрафные", pc(h, "ft"), pc(a, "ft"), "%", `${h.ft_m}/${h.ft_a}`, `${a.ft_m}/${a.ft_a}`],
      ["Подборы", BS.reb(h), BS.reb(a)],
      ["Передачи", h.ast, a.ast],
      ["Перехваты", h.stl, a.stl],
      ["Блок-шоты", h.blk, a.blk],
      ["Потери", h.tov, a.tov],
      ["Фолы", h.pf, a.pf],
    ];
    setHTML(el, `<div class="hd">
        <div class="side home">${logo(st.teams.home)}<span class="tn">${esc(st.teams.home.name)}</span></div>
        <div class="k">СТАТИСТИКА МАТЧА</div>
        <div class="side away"><span class="tn">${esc(st.teams.away.name)}</span>${logo(st.teams.away)}</div>
      </div>
      <div class="rows">${rows.map((r) => {
        const [lbl, hv, av, suf, hs, as] = r;
        const sum = (+hv || 0) + (+av || 0);
        const hw = sum ? Math.round((hv * 100) / sum) : 50;
        return `<div class="r"><div class="v h">${hv}${suf || ""}${hs ? `<small>${hs}</small>` : ""}</div>
          <div class="mid"><div class="lbl">${lbl}</div><div class="bar"><i class="bh" style="width:${hw}%"></i><i class="ba" style="width:${100 - hw}%"></i></div></div>
          <div class="v a">${as ? `<small>${as}</small>` : ""}${av}${suf || ""}</div></div>`;
      }).join("")}</div>`);
  }
  function pc(L, k) { return L[k + "_a"] ? Math.round((L[k + "_m"] * 100) / L[k + "_a"]) : 0; }

  // ---------------------------------------------------------------- лидеры
  function renderLeaders(st, D) {
    const el = $("#leaders");
    show(el, st.graphics.leaders);
    if (!st.graphics.leaders) return;
    const cats = [["pts", "ОЧКИ"], ["reb", "ПОДБОРЫ"], ["ast", "ПЕРЕДАЧИ"]];
    const cell = (t, key) => {
      const l = BS.leaders(st, D, key, t, 1)[0];
      const tm = st.teams[t];
      if (!l) return `<div class="ld empty"></div>`;
      return `<div class="ld ${t}" style="--c:${tm.color}">${photo(l.player, tm.color)}<div class="cap"><span class="num">${esc(l.player.num)}</span><span class="nm">${esc(BS.pname(l.player))}</span></div><div class="val">${l.value}</div></div>`;
    };
    setHTML(el, `<div class="hd"><div class="side home">${logo(st.teams.home)}<span class="tn">${esc(st.teams.home.name)}</span></div><div class="k">ЛИДЕРЫ МАТЧА</div><div class="side away"><span class="tn">${esc(st.teams.away.name)}</span>${logo(st.teams.away)}</div></div>
      <div class="cats">${cats.map(([k, lbl]) => `<div class="cat">${cell("home", k)}<div class="cl">${lbl}</div>${cell("away", k)}</div>`).join("")}</div>`);
  }

  // ---------------------------------------------------------------- итог / счёт по четвертям
  function renderSummary(st, D) {
    const el = $("#summary");
    const g = st.graphics;
    show(el, g.summary);
    if (!g.summary) return;
    const reg = BS.regularPeriods(st);
    const maxP = Math.max(st.clock.period, reg);
    const periods = [];
    for (let i = 1; i <= maxP; i++) periods.push(i);
    const lbl = (i) => (i <= reg ? (st.match.mode === "3x3" ? "ИГРА" : i + "Ч") : "ОТ" + (i - reg > 1 ? i - reg : ""));
    const label = g.summaryText || "СЧЁТ МАТЧА";
    const row = (t) => `<tr><td class="tn">${logo(st.teams[t], "lg sm")}${esc(st.teams[t].name)}</td>${periods.map((i) => `<td>${D.teams[t].periodScores[i] || 0}</td>`).join("")}<td class="tot">${D.teams[t].score}</td></tr>`;
    setHTML(el, `<div class="k">${esc(label)}</div>
      <div class="big">
        <div class="side home" style="--c:${st.teams.home.color}">${logo(st.teams.home, "lg xl")}<div class="tn">${esc(st.teams.home.name)}</div></div>
        <div class="score"><span>${D.teams.home.score}</span><i>:</i><span>${D.teams.away.score}</span></div>
        <div class="side away" style="--c:${st.teams.away.color}">${logo(st.teams.away, "lg xl")}<div class="tn">${esc(st.teams.away.name)}</div></div>
      </div>
      ${st.match.mode === "3x3" && periods.length === 1 ? "" : `<table class="per"><tr><th></th>${periods.map((i) => `<th>${lbl(i)}</th>`).join("")}<th>ИТОГ</th></tr>${row("home")}${row("away")}</table>`}
      ${st.match.title ? `<div class="foot">${esc(st.match.title)}</div>` : ""}`);
  }

  P.render = function (st, D) {
    document.body.dataset.mode = st.match.mode;
    renderBug(st, D);
    renderCard(st, D);
    renderTimeout(st, D);
    renderTitle(st);
    renderLineup(st, D);
    renderCompare(st, D);
    renderLeaders(st, D);
    renderSummary(st, D);
  };
})();
