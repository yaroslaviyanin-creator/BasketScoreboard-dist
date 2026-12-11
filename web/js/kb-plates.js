/* Плашки «Курчатов Баскет» (макеты из graphics-src/kurchatov-plates, холст каждой — 1920 px в ширину).
   Те же данные STATE, что и у плашек Суперкубка; слои анимируются через SC.anim (см. sc-anim.js). */
(function () {
  const SC = window.SC, esc = BS.esc, up = SC.up;
  const nm = (t) => up(t.short && t.short.length > 2 && t.name.length > 18 ? t.short : t.name);
  const LOGO = '<i class="kl"></i>';

  // ---- 1. Плашка «Счёт» (табло матча)
  function bug(st, S, D) {
    const A = SC.anim(2);
    const shot = BS.shotVisible(st) ? BS.shotText(st) : "";
    const row = (side, cls) => {
      const T = D.teams[side], tm = st.teams[side];
      return `<div class="rw ${cls}" ${A("wr", 1, cls === "a" ? 0 : 1, 2)}><i class="cc" style="background:${esc(tm.color || "#fff")}"></i><b class="nn fit">${esc(nm(tm))}</b><b class="sc">${T.score}</b><b class="fl">${T.fouls}</b></div>`;
    };
    return `<div class="tile" ${A("pop", 0)}>${LOGO}</div>${row("home", "a")}${row("away", "b")}<div class="tm" ${A("wu", 2)}><b>${esc(SC.clockText(st))}</b>${BS.matchSlot(st) ? `<small class="fit">${esc(up(BS.matchSlot(st)))}</small>` : ''}${shot !== "" ? `<em>${esc(shot)}</em>` : ""}</div>`;
  }

  // ---- 2. Результаты сыгранных матчей (если игр ещё нет — расписание)
  function schedule(st, S) {
    const A = SC.anim(1), o = S.schedule, K = S.kb;
    const all = SC.scheduleRows(st, S);
    const played = all.filter((r) => r.done), next = all.filter((r) => !r.done);
    let rows, label;
    const dual = o.mode === "both" || (o.mode === "auto" && played.length > 0);
    const slots = (matches, count) => Array.from({length: count}, (_, i) => matches[i]);
    if (dual) { rows = [...slots(played.slice(-2), 2), ...slots(next, 2)]; label = "РЕЗУЛЬТАТЫ · РАСПИСАНИЕ"; }
    else { rows = slots(next, 4); label = "РАСПИСАНИЕ ИГР"; }
    const body = rows.map((match, i) => {
      const r = match || {};
      const score = String(r.score || "").split(":");
      const mid = r.done ? `<b>${esc(score[0] || "—")}</b><s></s><b>${esc(score[1] || "—")}</b>` : `<b class="tmv">${esc(r.time || "—")}</b>`;
      const meta = [r.gender, r.done && r.time].filter(Boolean).join(' · ');
      return `<div class="rw r${i % 4}" ${A("wd", 1, i, rows.length)}><span class="l fit">${esc(up(r.a))}</span><span class="m${meta ? ' with-meta' : ''}">${mid}${meta ? `<small>${esc(meta)}</small>` : ''}</span><span class="r2 fit">${esc(up(r.b))}</span></div>`;
    }).join("");
    return `<div class="hd" ${A("wr", 0)}>${LOGO}<b class="fit">${esc(up(K.resultsTitle))}</b><em class="fit" ${A("fade", 1, 0, 1)}>${esc(label)}</em></div><div class="bd">${body}</div>`;
  }

  // ---- 3. Превью матча / итоговый счёт
  function result(st, S, D) {
    const A = SC.anim(2), o = S.result, fin = SC.isFinal(st, S);
    const wing = (side, cls) => `<div class="wg ${cls}${fin ? ' final' : ''}" ${A(cls === "L" ? "wl" : "wr", 1)}><b class="fit">${esc(nm(st.teams[side]))}</b>${fin ? `<strong>${D.teams[side].score}</strong>` : ""}</div>`;
    const city = (side, cls) => `<span class="ct ${cls} fit">${esc(up(o[side === "home" ? "cityHome" : "cityAway"] || st.teams[side].city || ""))}</span>`;
    return `<div class="lb" ${A("wu", 2)}><b>${esc(up(fin ? o.finalTitle : o.previewTitle))}</b></div>${wing("home", "L")}${wing("away", "R")}<div class="cn" ${A("pop", 0)}>${LOGO}</div><div class="wh" ${A("ctr", 1)}>${city("home", "L")}<span class="sg fit">${esc(up([o.stage, o.gender, st.match.time].filter(Boolean).join(" · ")))}</span>${city("away", "R")}</div>`;
  }

  // ---- 4. Судейская бригада (первые два судьи из списка пульта; справа — «должность/город»)
  function judges(st, S) {
    const A = SC.anim(1), K = S.kb, list = (S.referees || []).slice(0, 2);
    while (list.length < 2) list.push({name: "", role: ""});
    return `<div class="hd" ${A("wr", 0)}>${LOGO}<b class="fit">${esc(up(K.judgesTitle))}</b></div><div class="bd">${list.map((p, i) => `<div class="rw" ${A("wd", 1, i, 2)}><span class="l fit">${esc(up(p.name))}</span><span class="r2 fit">${esc(up(p.role))}</span></div>`).join("")}</div>`;
  }

  // ---- 5. Составы команд
  function rosters2(st, S) {
    const A = SC.anim(2), K = S.kb, o = S.rosters;
    const pn = (p) => up([p.first, p.last].filter(Boolean).join(" ") || p.num);
    const half = (side, city, cls) => {
      const tm = st.teams[side], rows = (tm.players || []).slice(0, 4);
      while (rows.length < 4) rows.push({num: "", first: "", last: ""});   // форма плашки не зависит от числа игроков
      return `<div class="hf ${cls}" ${A(cls === "L" ? "wl" : "wr", 1)}><div class="ch"><b class="fit">${esc(up([nm(tm), city].filter(Boolean).join(" · ")))}</b></div>${rows.map((p, i) => `<div class="pl r${i}"><i>${esc(p.num)}</i><span class="fit">${esc(pn(p))}</span></div>`).join("")}</div>`;
    };
    return `<div class="pill" ${A("wu", 2)}><b>${esc(up(K.rostersTitle))}</b></div><div class="ban" ${A("ctr", 0)}></div><div class="lg" ${A("pop", 0)}>${LOGO}</div>${half("home", o.cityHome || st.teams.home.city || "", "L")}${half("away", o.cityAway || st.teams.away.city || "", "R")}`;
  }

  // ---- 6. Комментаторы / персона (микрофон; имя «Имя Фамилия / Имя Фамилия»)
  function persona(st, S) {
    const A = SC.anim(2), o = S.persona, K = S.kb;
    const role = o.role || o.head || K.commentTitle;
    // имя не выбрано — показываем список комментаторов из пульта («Имя Фамилия / Имя Фамилия»)
    const who = o.name || (S.commentators || []).map((p) => p.name).filter(Boolean).slice(0, 2).join(" / ");
    return `<div class="ic" ${A("pop", 0)}><i class="mic"></i></div><div class="pn" ${A("wr", 1)}><b class="fit">${esc(up(who))}${o.name && o.num !== "" ? " · " + esc(o.num) : ""}</b></div><div class="rl" ${A("wu", 2)}><span class="fit">${esc(up(role))}</span></div>`;
  }

  SC.kb = {bug, schedule, result, judges, rosters2, persona,
    intro: SC.simple.intro, refview: SC.simple.refview, groups: SC.simple2.groups};
})();
