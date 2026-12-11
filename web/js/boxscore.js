let LS, LD;            // живое состояние табло
let S, D;              // то, что показано сейчас (живое или из архива)
let P = null;          // загруженный архивный протокол
let list = [];         // компактный список протоколов
let loadErr = "";
let loadSeq = 0;
let sel = new URLSearchParams(location.search).get("match") || "";

const isLive = () => sel === "" || (LS && LS.tournament && LS.tournament.activeMatchId === sel);
const fmtDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? d.split("-").reverse().join(".") : d || "");

BS.connect((st, d) => { LS = st; LD = d; show(); });
setInterval(() => { if (isLive() && S) render(); }, 5000);   // минуты игроков обновляются
setInterval(refreshList, 10000);
refreshList();
if (sel) loadArchive();

async function refreshList() {
  try {
    const r = await fetch("/api/protocols");
    list = (await r.json()).protocols || [];
  } catch (_) { return; }
  buildPick();
  const row = list.find((x) => x.id === sel);
  if (!isLive() && P && row && row.savedAt !== P.savedAt) { P = null; loadArchive(); }   // протокол обновили (правка счёта)
}

function buildPick() {
  const pick = document.getElementById("pick");
  const act = LS && LS.tournament ? LS.tournament.activeMatchId : null;
  const live = LS ? " · " + (LS.teams.home.name || "") + " — " + (LS.teams.away.name || "") : "";
  let html = `<option value="">Текущий матч (Live)${BS.esc(live)}</option>`;
  let date = null;
  for (const r of list) {
    if (r.date !== date) { if (date !== null) html += "</optgroup>"; html += `<optgroup label="${BS.esc(fmtDate(r.date))}">`; date = r.date; }
    const tag = r.id === act ? " · идёт сейчас" : r.manualOnly ? " · счёт вручную" : !r.finished ? " · не завершён" : "";
    html += `<option value="${BS.esc(r.id)}">${BS.esc((r.time || "—") + " · " + (r.court || "—") + " · " + r.teamA + " " + r.scoreA + ":" + r.scoreB + " " + r.teamB + tag)}</option>`;
  }
  if (date !== null) html += "</optgroup>";
  if (sel && !list.some((r) => r.id === sel) && !isLive()) html += `<option value="${BS.esc(sel)}">${BS.esc(sel)}</option>`;
  if (pick.dataset.h !== html) { pick.innerHTML = html; pick.dataset.h = html; }
  pick.value = sel;
}

document.getElementById("pick").onchange = (e) => {
  sel = e.target.value;
  history.replaceState(null, "", sel ? "?match=" + encodeURIComponent(sel) : location.pathname);   // ссылку можно скопировать
  P = null; loadErr = "";
  if (isLive()) show(); else loadArchive();
};

async function loadArchive() {
  if (isLive() || (P && P.id === sel)) return show();
  const seq = ++loadSeq, id = sel;
  S = D = null;
  document.getElementById("out").innerHTML = '<div class="empty">Загрузка протокола…</div>';
  try {
    const r = await fetch("/api/protocol/" + encodeURIComponent(id));
    if (seq !== loadSeq) return;
    if (!r.ok) { loadErr = "Протокол матча «" + id + "» не найден. Выберите другой в списке сверху."; P = null; return show(); }
    P = await r.json();
    loadErr = "";
  } catch (_) {
    if (seq !== loadSeq) return;
    loadErr = "Не удалось загрузить протокол."; P = null;
  }
  show();
}

function show() {
  buildPick();
  if (isLive()) {
    if (!LS) return;
    S = LS; D = LD;
  } else if (P && P.id === sel) {
    if (P.manualOnly) S = D = null;
    else { S = P.state; D = P._d || (P._d = BS.derive(P.state)); }
  } else {
    S = D = null;
    if (loadErr) document.getElementById("out").innerHTML = '<div class="empty">' + BS.esc(loadErr) + "</div>";
    return render();
  }
  render();
}

function cols() {
  const m = S.match.mode;
  const a = m === "3x3" ? [["p1", "1-очк"], ["p2", "2-очк"]] : [["p2", "2-очк"], ["p3", "3-очк"]];
  return [
    ["Мин", (L) => BS.fmtMin(BS.liveMs(S, L))], ["Очки", (L) => L.pts],
    ["С игры", (L) => { const f = BS.fgOf(L, m); return f.m + "/" + f.a; }], ["%", (L) => BS.pct(BS.fgOf(L, m).m, BS.fgOf(L, m).a)],
    [a[0][1], (L) => L[a[0][0] + "_m"] + "/" + L[a[0][0] + "_a"]], [a[1][1], (L) => L[a[1][0] + "_m"] + "/" + L[a[1][0] + "_a"]],
    ["Штр", (L) => L.ft_m + "/" + L.ft_a], ["%Штр", (L) => BS.pct(L.ft_m, L.ft_a)],
    ["ПдА", (L) => L.oreb], ["ПдЗ", (L) => L.dreb], ["Подб", (L) => BS.reb(L)],
    ["Пер", (L) => L.ast], ["Пх", (L) => L.stl], ["Бл", (L) => L.blk], ["Пт", (L) => L.tov], ["Фолы", (L) => L.pf], ...(m === "5x5" ? [["ФС", L => L.drawn], ["БП", L => L.fastPts]] : []), ["+/−", (L) => (L.pm > 0 ? "+" : "") + L.pm],
  ];
}

function teamRows(t) {
  const tm = S.teams[t], T = D.teams[t];
  const ps = (tm.players || []).slice().sort((a, b) => (parseInt(a.num) || 999) - (parseInt(b.num) || 999));
  const C = cols();
  const rows = ps.map((p) => [p.num, BS.pname(p, true) + (p.starter ? " *" : "")].concat(C.map(([, f]) => f(T.players[p.id] || BS.emptyLine()))));
  const tot = ["", "Команда"].concat(C.map(([n, f]) => (n === "Мин" || n === "+/−" ? "" : f(T.line))));
  tot[3] = T.score; // счёт с учётом ручных правок
  return { head: ["№", "Игрок"].concat(C.map((c) => c[0])), rows, tot };
}

/** Итоговый счёт в порядке «хозяева : гости»; ручная правка в архиве важнее журнала. */
function finalScore() {
  const log = { home: D.teams.home.score, away: D.teams.away.score };
  if (!P || !P.finalScore) return { ...log, edited: false, log };
  const f = P.finalScore;
  return P.homeIsA ? { home: f.A, away: f.B, edited: true, log } : { home: f.B, away: f.A, edited: true, log };
}


function badgeHtml() {
  if (isLive()) return '<div class="badge live">● Live · текущий матч на табло</div>';
  if (!P) return "";
  const m = P.meta || {};
  const where = [fmtDate(m.date), m.time, m.court, m.stage, m.gender].filter(Boolean).join(" · ");
  const state = P.manualOnly ? "Архив · Счёт введён вручную" : P.finished ? "Архив · Матч завершён" : "Архив · Матч снят с табло до завершения";
  let html = `<div class="badge${P.manualOnly || !P.finished ? " manual" : ""}">${BS.esc(state)}${where ? " · " + BS.esc(where) : ""}</div>`;
  if (P.manualOnly) html += `<div class="note">${BS.esc(P.note || "Счёт введён вручную, детальная статистика не велась")}</div>`;
  return html;
}

function playRows() {
  return D.events.map((e) => [BS.evTime(S, e), S.teams[e.team]?.name || "", BS.describe(S, e)]);
}

/** Транслитерация с сохранением регистра: «Боги-Баскетбола» → «Bogi-Basketbola». */
const TR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
function slug(s) {
  return [...String(s || "")].map((c) => {
    const low = c.toLowerCase(), t = TR[low];
    if (t === undefined) return c;
    return c !== low ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }).join("").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Имя файла: protocol_<ЧЧММ>_<Команда-А>_vs_<Команда-Б> по выбранному протоколу. */
function fileBase() {
  const arch = !isLive() && P;
  const m = arch ? P.meta || {} : {};
  const a = arch ? (m.teamA || {}).name : S && S.teams.home.name;
  const b = arch ? (m.teamB || {}).name : S && S.teams.away.name;
  let when = ((arch ? m.time : S && S.match.time) || "").replace(/\D/g, "");
  if (!when) when = ((arch ? m.date : S && S.match.date) || "").replace(/\D/g, "");
  return ["protocol", when, slug(a), "vs", slug(b)].filter(Boolean).join("_");
}

function renderManual() {
  const m = P.meta || {}, a = m.teamA || {}, b = m.teamB || {};
  const where = [fmtDate(m.date), m.time, m.court, m.stage, m.gender, m.mode === "3x3" ? "3×3" : m.mode === "5x5" ? "5×5" : ""].filter(Boolean).join(" · ");
  return `${badgeHtml()}<h1>Протокол матча</h1>
    <div class="meta">${BS.esc(where)}</div>
    <div class="score">${BS.esc(a.name || "")} ${P.scoreA} : ${P.scoreB} ${BS.esc(b.name || "")}</div>`;
}

function render() {
  const out = document.getElementById("out");
  const arch = !isLive();
  document.getElementById("rfbPrint").hidden = arch || !S || S.match.mode !== "5x5";   // бланк РФБ строится по живому табло
  if (arch && P && P.manualOnly && P.id === sel) {
    document.title = fileBase();
    out.innerHTML = renderManual();
    return;
  }
  if (!S) return;
  document.title = fileBase();
  const reg = BS.regularPeriods(S);
  const per = [];
  for (let i = 1; i <= Math.max(S.clock.period, reg); i++) per.push(i);
  const pl = (i) => (i <= reg ? (S.match.mode === "3x3" ? "Игра" : i + "Ч") : "ОТ" + (i - reg > 1 ? i - reg : ""));
  const fs = finalScore();
  let html = `${badgeHtml()}<h1>${BS.esc(S.match.title || "Протокол матча")}</h1>
    <div class="meta">${BS.esc([S.match.date, S.match.time, S.match.venue, S.match.mode === "3x3" ? "3×3" : "5×5"].filter(Boolean).join(" · "))}</div>
    <div class="score">${BS.esc(S.teams.home.name)} ${fs.home} : ${fs.away} ${BS.esc(S.teams.away.name)}</div>
    ${fs.edited ? `<div class="note">Итоговый счёт исправлен вручную. По журналу событий: ${fs.log.home} : ${fs.log.away}.</div>` : ""}
    <table class="per"><tr><th></th>${per.map((i) => `<th>${pl(i)}</th>`).join("")}<th>Итог</th></tr>
    ${["home", "away"].map((t) => `<tr><td class="l">${BS.esc(S.teams[t].name)}</td>${per.map((i) => `<td>${D.teams[t].periodScores[i] || 0}</td>`).join("")}<td><b>${fs[t]}</b></td></tr>`).join("")}</table>`;
  for (const t of ["home", "away"]) {
    const r = teamRows(t);
    html += `<h2 style="--c:${BS.esc(S.teams[t].color)}">${BS.esc(S.teams[t].name)}${S.teams[t].coach ? ` <span style="font-weight:400;color:#666">· тренер ${BS.esc(S.teams[t].coach)}</span>` : ""}</h2>
      <table><tr>${r.head.map((h) => `<th>${h}</th>`).join("")}</tr>
      ${r.rows.map((row) => `<tr>${row.map((c, i) => `<td class="${i === 1 ? "l" : ""}">${BS.esc(c)}</td>`).join("")}</tr>`).join("")}
      <tr class="tot">${r.tot.map((c, i) => `<td class="${i === 1 ? "l" : ""}">${BS.esc(c)}</td>`).join("")}</tr></table>`;
  }
  html += `<p style="color:#777;font-size:11px">* — стартовый состав. ПдА/ПдЗ — подборы в атаке/защите, Пер — передачи, Пх — перехваты, ФС — заработанные фолы, БП — очки быстрого прорыва, Бл — блок-шоты, Пт — потери.</p>`;
  if (S.match.mode === "5x5") {
    html += '<h2>Карты бросков</h2><div style="display:flex;gap:24px">' + ["home", "away"].map((t) => {
      const shots = D.events.filter((e) => e.team === t && e.kind === "shot" && !e.ft);
      return `<section style="width:45%;break-inside:avoid"><b>${BS.esc(S.teams[t].name)}</b>${ShotMap.draw(shots)}<small>С координатами: ${shots.filter((e) => ShotMap.valid(e.point)).length} из ${shots.length}. ● попадание, × промах</small></section>`;
    }).join("") + "</div>";
  }
  // журнал событий показываем в обоих форматах: в архиве он нужен и для 3×3
  html += "<h2>Ход игры</h2><table><tr><th>Время</th><th>Команда</th><th>Действие</th></tr>" +
    playRows().map((row) => "<tr>" + row.map((v) => "<td>" + BS.esc(v) + "</td>").join("") + "</tr>").join("") + "</table>";
  out.innerHTML = html;
}

document.getElementById("csv").onclick = () => {
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const lines = [];
  if (!isLive() && P && P.manualOnly) {
    const m = P.meta || {};
    lines.push([[m.stage, m.gender].filter(Boolean).join(" · ") || "Протокол", m.date, m.court].map(q).join(";"));
    lines.push([(m.teamA || {}).name, P.scoreA, ":", P.scoreB, (m.teamB || {}).name].map(q).join(";"));
    lines.push(q(P.note || "Счёт введён вручную, детальная статистика не велась"));
  } else if (S) {
    const fs = finalScore();
    lines.push([S.match.title || "Протокол", S.match.date, S.match.venue].map(q).join(";"));
    lines.push([S.teams.home.name, fs.home, ":", fs.away, S.teams.away.name].map(q).join(";"));
    if (fs.edited) lines.push(q("Итоговый счёт исправлен вручную. По журналу событий: " + fs.log.home + ":" + fs.log.away));
    for (const t of ["home", "away"]) {
      const r = teamRows(t);
      lines.push("");
      lines.push(q(S.teams[t].name));
      lines.push(r.head.map(q).join(";"));
      for (const row of r.rows.concat([r.tot])) lines.push(row.map(q).join(";"));
    }
    lines.push("", ...[["Время", "Команда", "Действие"], ...playRows()].map((row) => row.map(q).join(";")));
  } else return;
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileBase() + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
