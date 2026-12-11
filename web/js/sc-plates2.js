/* Плашки Суперкубка, часть 2: расписание/результаты, превью/итог, таймер и общий render. */
(function () {
  const SC = window.SC, esc = BS.esc, up = SC.up;

  // ---- строки расписания из турнирной сетки
  function teamName(tr, id) {
    const t = (tr.teams || []).find((x) => x.id === id);
    return t ? t.name || t.short || "" : "";
  }
  SC.bracketRows = function (st) {
    const tr = st.tournament || {};
    const ms = (tr.matches || []).slice().sort((a, b) => a.round - b.round || a.index - b.index);
    const manual = (st.graphics.sc.schedule.rows || []);
    // время и Ж/М, вписанные вручную в строки пульта, важнее данных сетки (сопоставление по id матча или паре команд)
    const row = (m, done) => {
      const a = teamName(tr, m.teamAId), b = teamName(tr, m.teamBId);
      const o = manual.find((r) => (r.mid && r.mid === m.id) || (r.a === a && r.b === b)) || {};
      return {mid: m.id, gender: o.gender || m.gender || "", a, b, score: done ? m.scoreA + ":" + m.scoreB : "", time: o.time || m.time || "", done, stage: m.label || ""};
    };
    return [
      ...ms.filter((m) => m.status === "finished").map((m) => row(m, true)),
      ...ms.filter((m) => m.status !== "finished" && m.teamAId && m.teamBId).map((m) => row(m, false))
    ];
  };
  SC.scheduleRows = (st, S) => {
    const o = S.schedule;
    return o.source === 'schedule' ? BS.fixtureRows(st) : o.source === 'manual' ? o.rows.filter(r => r.a || r.b) : SC.bracketRows(st);
  };
  function rowHtml(r, i, played, A, step, row, rows) {
    const v = played ? r.score.replace(":", " : ") : r.time;
    return `<div class="rw ${i % 2 ? "e" : ""}" ${A("wd", step, row, rows)}><div class="g h">${esc(r.gender)}</div><div class="t r"><span class="fit">${esc(r.a)}</span><i class="h">X</i><span class="fit">${esc(r.b)}</span></div><div class="v n${played && r.time ? ' with-meta' : ''}"><span>${esc(v)}</span>${played && r.time ? `<small>${esc(r.time)}</small>` : ''}</div></div>`;
  }
  function schedule(st, S) {
    const o = S.schedule;
    const all = SC.scheduleRows(st, S);
    const played = all.filter((r) => r.done).slice(-2);
    const dual = o.mode === "both" ? true : o.mode === "schedule" ? false : played.length > 0;
    const next = all.filter((r) => !r.done);
    const stage = o.stage || (next[0] && next[0].stage) || "";
    let body;
    const A = SC.anim(2), pl = played, nx = next.slice(0, dual ? 2 : 4), total = dual ? 2 + pl.length + nx.length : 1 + nx.length;
    let n = 0;
    if (dual) {
      body = `<div class="sub h" ${A("wd", 2, n++, total)}><span>${esc(up(o.city))} · РЕЗУЛЬТАТЫ</span><span class="tm">СЧЁТ</span></div>${pl.map((r, i) => rowHtml(r, i, true, A, 2, n++, total)).join("")}<div class="band h" ${A("wd", 2, n++, total)}><span>ПРЕДСТОЯЩИЕ ИГРЫ</span><span class="tm">ВРЕМЯ ИГРЫ</span></div>${nx.map((r, i) => rowHtml(r, i, false, A, 2, n++, total)).join("")}`;
    } else {
      body = `<div class="sub h" ${A("wd", 2, n++, total)}><span>${esc(up(o.city))}</span><span class="tm">ВРЕМЯ ИГРЫ</span></div>${nx.map((r, i) => rowHtml(r, i, false, A, 2, n++, total)).join("")}`;
    }
    return `<div class="tile logo" ${A("pop", 0)}></div><div class="stage h" ${A("wr", 1)}><span>${esc(up(stage))}</span></div><div class="main"><div class="hd h" ${A("wr", 1)}><span class="fit">${dual ? (o.source === 'schedule' ? 'РАСПИСАНИЕ И РЕЗУЛЬТАТЫ' : esc(up(o.title))) : 'РАСПИСАНИЕ ИГР'}</span><span class="y">${esc(o.year)}</span></div>${body}</div>`;
  }

  // ---- 9/10. Превью матча / Итоговый счёт
  SC.isFinal = (st, S) => S.result.override === "final" || (S.result.override === "auto" && !!st.match.finished);
  function result(st, S, D) {
    const o = S.result, fin = SC.isFinal(st, S), A = SC.anim(2);
    const side = (t, cls, city) => `<div class="sd ${cls}"><span class="ct r fit multiline">${esc(city)}</span><span class="tn h fit">${esc(SC.tname(st.teams[t]))}</span></div>`;
    const score = (t) => (fin ? D.teams[t].score : SC.SHIELD);
    return `<div class="lb r fit" ${A("wu", 2)}>${esc(fin ? o.finalTitle : o.previewTitle)}</div><div class="bar" ${A("ctr", 1)}>${side("home", "L", o.cityHome || st.teams.home.city || "")}<div class="cn"></div>${side("away", "R", o.cityAway || st.teams.away.city || "")}</div><div class="sc2" ${A("ctr", 1)}><div class="a ${fin ? "n" : ""}">${score("home")}</div><div class="m"></div><div class="b ${fin ? "n" : ""}">${score("away")}</div></div><div class="logo big" ${A("pop", 0)}></div><div class="ft" ${A("ctr", 1)}><span class="r fit">${esc(o.stage)}</span><span class="h fixture-meta">${esc([o.gender, st.match.time].filter(Boolean).join(' · '))}</span></div>`;
  }

  // ---- 12. таймер перерыва
  function timerText(S) {
    const o = S.timer;
    // идёт отсчёт → остаток до until (не ниже 0); пауза → сохранённый остаток; иначе — заданное время
    const ms = o.until ? Math.max(0, o.until - BS.now()) : (o.pausedMs > 0 ? o.pausedMs : (o.seconds || 0) * 1000);
    const sec = Math.ceil(ms / 1000);
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function timer(st, S) {
    const o = S.timer, r = S.result, A = SC.anim(2);
    const SH = '<svg viewBox="0 0 104 104"><path d="M3 6Q52 -4 101 6L101 40Q96 82 52 100Q8 82 3 40Z" fill="none" stroke="#fff" stroke-width="2"/></svg>';
    const nm = (t) => `<div class="tr ${t === "home" ? "a" : "b"}" ${A("wr", 1, t === "home" ? 0 : 1, 2)}>${SH}<div class="tx"><div class="nn h fit">${esc(SC.tname(st.teams[t]))}</div><div class="cc r">${esc((t === "home" ? r.cityHome : r.cityAway) || st.teams[t].city || "")}</div></div></div>`;
    return `<div class="bgl" ${A("fade", 0)}></div><div class="tl" ${A("wr", 0)}><div class="lg"></div><div class="vt h">СУПЕРКУБОК<br>РОССИИ<br>ПО БАСКЕТБОЛУ<br>3Х3</div></div><i class="d d1" ${A("fade", 1, 0, 3)}></i><i class="d d2" ${A("fade", 1, 1, 3)}></i><i class="d d3" ${A("fade", 1, 2, 3)}></i>${nm("home")}${nm("away")}<div class="tm n" ${A("wu", 2, 0, 2)}>${timerText(S)}</div><div class="bt" ${A("wu", 2, 1, 2)}><div class="chk"></div><div class="lb h">${esc(o.label)}</div><div class="lb2 r">${esc(r.stage)}</div><div class="gd h">${esc(r.gender)}</div>${SC.RFB}</div>`;
  }

  // реестр сборщиков плашек Суперкубка; отрисовкой и жизненным циклом занимается sc-render.js
  SC.sc = {
    intro: SC.simple.intro, rosters2: SC.simple.rosters2, roster1: SC.simple.roster1, bug: SC.simple.bug,
    persona: SC.simple.persona, refview: SC.simple.refview, schedule, result, timer,
    groups: SC.simple2.groups, standings: SC.simple2.standings
  };
})();
