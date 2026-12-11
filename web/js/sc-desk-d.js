/* Пульт плашек (часть 4): запись полей, кнопки, режим комплекта, «Подтянуть из сетки» без потери ручных данных. */
(() => {
  const X = window.SCD, $ = BS.$;
  const clone = (v) => JSON.parse(JSON.stringify(v));

  function save(el) {
    const path = el.dataset.p;
    const value = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) || 0 : el.value;
    const keys = path.split(".");
    const idx = keys.findIndex((k) => /^\d+$/.test(k));
    if (idx >= 0) {   // ячейка внутри массива: массив заменяется целиком (допускается вложенность groups.list.0.rows.1.team)
      const arrPath = keys.slice(0, idx).join("."), rest = keys.slice(idx);
      const arr = clone(X.get(arrPath));
      let t = arr;
      for (let i = 0; i < rest.length - 1; i++) t = t[rest[i]];
      t[rest[rest.length - 1]] = value;
      return BS.set("graphics.sc." + arrPath, arr);
    }
    const key = keys.pop();
    return BS.patch("graphics.sc" + (keys.length ? "." + keys.join(".") : ""), { [key]: value });
  }
  X.root.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.p) save(el).catch((err) => BS.toast(err.message));
    else if (el.dataset.list) {
      const list = el.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [n, r] = l.split("|"); return { name: n.trim(), role: (r || "").trim() }; });
      BS.set("graphics.sc." + el.dataset.list, list);
    }
  });

  // строки расписания из сетки; время и Ж/М, уже вписанные вручную, сохраняются (сопоставление по id матча или по паре команд)
  X.pullRows = () => {
    const S = X.S, old = S.graphics.sc.schedule.rows || [];
    const all = S.graphics.sc.schedule.source === 'schedule' ? BS.fixtureRows(S) : SC_ROWS(S);
    const played = all.filter((r) => r.done).slice(-2), next = all.filter((r) => !r.done);
    const picked = [...played, ...next.slice(0, played.length ? 2 : 4)];
    const out = picked.map((r) => {
      const prev = old.find((o) => (o.mid && o.mid === r.mid) || (o.a === r.a && o.b === r.b));
      return { mid: r.mid, gender: (prev && prev.gender) || r.gender || "", a: r.a, b: r.b, score: r.score, time: (prev && prev.time) || r.time || "", done: r.done };
    });
    while (out.length < 4) out.push({ mid: "", gender: "", a: "", b: "", score: "", time: "", done: false });
    return out;
  };
  function SC_ROWS(S) {
    const tr = S.tournament || {}, nm = (id) => ((tr.teams || []).find((t) => t.id === id) || {}).name || "";
    const ms = (tr.matches || []).slice().sort((a, b) => a.round - b.round || a.index - b.index);
    return [
      ...ms.filter((m) => m.status === "finished").map((m) => ({ mid: m.id, gender: m.gender || "", a: nm(m.teamAId), b: nm(m.teamBId), score: m.scoreA + ":" + m.scoreB, time: m.time || "", done: true })),
      ...ms.filter((m) => m.status !== "finished" && m.teamAId && m.teamBId).map((m) => ({ mid: m.id, gender: m.gender || "", a: nm(m.teamAId), b: nm(m.teamBId), score: "", time: m.time || "", done: false }))
    ];
  }

  function poolPages(st) {
    const pools = new Map();
    for (const g of st.tournament.groups || []) {
      const key = JSON.stringify([g.competition,g.gender]);
      if (!pools.has(key)) pools.set(key, []);
      pools.get(key).push(g);
    }
    const pages = [];
    for (const [key,groups] of pools) {
      for (let i=0; i<groups.length; i+=4) {
        const g=groups[i], title=({'М':'Мужчины','Ж':'Женщины'})[g.gender] || g.gender || 'Без категории';
        pages.push({key:key+':'+i, title:[title,g.courts.join('/'),groups.length>4 ? `Часть ${1+i/4}` : ''].filter(Boolean).join(' · '), groups:groups.slice(i,i+4)});
      }
    }
    return pages;
  }
  function syncPoolSource(st) {
    const select = $('#scPoolSource'), selected = select.value;
    const options = poolPages(st).map(p=>`<option value="${BS.esc(p.key)}">${BS.esc(p.title)}</option>`).join('');
    if (select.dataset.options !== options) {
      select.innerHTML = options; select.dataset.options = options;
      if ([...select.options].some(o=>o.value===selected)) select.value = selected;
      else if (st.match.gender) {
        const current = poolPages(st).find(p=>p.groups[0].gender===st.match.gender);
        if (current) select.value=current.key;
      }
    }
    $('#scPullPools').disabled = !options;
  }
  function pullPools(st) {
    const page = poolPages(st).find(p=>p.key===$('#scPoolSource').value);
    if (!page) return;
    const names = new Map(st.tournament.teams.map(t=>[t.id,t.name]));
    const list = page.groups.map(g=>({name:g.name, rows:g.rows.map(r=>({team:names.get(r.teamId) || '', val:String(r.wins), stats:r}))}));
    while (list.length<4) list.push({name:'', rows:[]});
    for (const g of list) while(g.rows.length<5) g.rows.push({team:'', val:''});
    BS.set('graphics.sc.groups.list',list).then(()=>BS.toast('Таблицы групп обновлены')).catch(()=>{});
  }
  const clickHandler = (e) => {
    const S = X.S, D = X.D, b = e.target.closest("button");
    if (!b || !S) return;
    if (b.dataset.review) BS.set('graphics.sc.refview.title', b.dataset.review);
    else if (b.id === 'scReviewToggle') BS.act('scLive', { id: 'refview', on: !S.graphics.sc.live.includes('refview') });
    else if (b.dataset.live) BS.act("scLive", { id: b.dataset.live, on: !S.graphics.sc.live.includes(b.dataset.live) });
    else if (b.dataset.ed) BS.act("setEdition", { which: "graphics", edition: b.dataset.ed });
    else if (b.id === "scFinish") {
      const fin = !!S.match.finished;
      if (fin || confirm("Завершить матч со счётом " + D.teams.home.score + ":" + D.teams.away.score + "?")) BS.act("finishMatch", { on: !fin });
    } else if (b.id === 'scPullPools') pullPools(S);
    else if (b.id === "scPull") {
      const fixtures = S.graphics.sc.schedule.source === 'schedule';
      if (!(fixtures ? S.tournament.schedule : S.tournament.matches)?.length) return BS.toast('Нет матчей: заполните /bracket.html или введите строки вручную');
      BS.set("graphics.sc.schedule.rows", X.pullRows()).then(() => BS.patch("graphics.sc.schedule", { source: "manual" }));
    } else if (b.id === "scTStart") {
      const ms = X.timerLeftMs();
      if (ms > 0) BS.patch("graphics.sc.timer", { until: BS.now() + ms, pausedMs: 0 });
    } else if (b.id === "scTPause") {
      const t = S.graphics.sc.timer;
      if (t.until) BS.patch("graphics.sc.timer", { until: 0, pausedMs: Math.max(0, t.until - BS.now()) });
    } else if (b.id === "scTReset") BS.patch("graphics.sc.timer", { until: 0, pausedMs: 0 });
    else if (b.dataset.who) {
      const [key, i] = b.dataset.who.split(":"), p = S.graphics.sc[key][+i];
      BS.patch("graphics.sc.persona", { head: key === "referees" ? "СУДЬЯ" : "КОММЕНТАТОР", name: p.name, num: "", role: p.role || (key === "referees" ? "Судья" : "Комментатор"), mid: "", right: "" });
    }
  };
  X.root.addEventListener("click", clickHandler);
  X.top.addEventListener("click", clickHandler);
  document.addEventListener("click", (e) => { if (e.target.closest("[data-ed]") && !X.top.contains(e.target) && !X.root.contains(e.target)) clickHandler(e); });
  BS.connect((s, d) => { X.S = s; X.D = d; X.sync(); syncPoolSource(s); });
  setInterval(() => { if (X.S && X.S.graphics.sc.timer.until) X.sync(); }, 500);   // обратный отсчёт в пульте
})();
