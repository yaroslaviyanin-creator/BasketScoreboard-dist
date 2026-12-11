/* Турнирная сетка: дерево плей-офф, связь с табло. */
const $ = BS.$;
const esc = BS.esc;
const DISPLAY = new URLSearchParams(location.search).get("view") === "display";
let S = null, D = null, T = null, tab = DISPLAY ? "bracket" : "schedule", editId = null;
document.body.classList.toggle("display", DISPLAY);

BS.connect((st, d) => { S = st; D = d; T = st.tournament; render(); });

function teamById(id) { return (T.teams || []).find((t) => t.id === id) || null; }

function feeder(m, slot) {
  const f = T.matches.find((x) => x.nextMatchId === m.id && x.nextSlot === slot);
  if (f) return "Победитель: " + f.label;
  const g = T.matches.find((x) => x.loserNextMatchId === m.id && x.loserNextSlot === slot);
  return g ? "Проигравший: " + g.label : "TBD";
}

/** Счёт идущего матча берётся с табло в реальном времени. */
function liveScore(m) {
  const sd = T.activeSides;
  if (!sd || m.id !== T.activeMatchId || !D) return null;
  const h = D.teams.home.score, a = D.teams.away.score;
  return sd.home === m.teamAId ? { A: h, B: a } : { A: a, B: h };
}

function entryButtons(m) {
  const live = m.id === T.activeMatchId;
  if (DISPLAY || m.status === 'finished' || !m.teamAId || !m.teamBId || m.teamAId === m.teamBId) return '';
  const attrs = `data-match="${esc(m.id)}" class="${live ? 'ok' : 'primary'}"${live ? ' title="Идёт сейчас — без сброса"' : ''}`;
  return `<button data-enter="timer" ${attrs}>Время</button><button data-enter="stats" ${attrs}>Статистика</button>`;
}

/** Протокол: у идущей игры — живой /boxscore.html, у сыгранной — сохранённый архив. */
function protoButton(m) {
  const live = m.id === T.activeMatchId;
  if (m.kind === 'ceremony' || !(live || m.hasProtocol)) return '';
  return `<button data-proto="${live ? '' : esc(m.id)}" title="${live ? 'Живой протокол идущей игры' : 'Протокол матча (архив)'}">Протокол</button>`;
}

function card(m) {
  const live = m.id === T.activeMatchId, ls = live ? liveScore(m) : null;
  const row = (slot) => {
    const tm = teamById(m["team" + slot + "Id"]);
    const sc = ls ? ls[slot] : m.status === "finished" ? m["score" + slot] : "";
    const win = m.winnerId && m.winnerId === m["team" + slot + "Id"];
    return `<div class="tr ${win ? "win" : ""} ${tm ? "" : "tbd"}" style="--c:${tm ? esc(tm.color) : "#444"}">` +
      `${tm && tm.logo ? `<img src="${esc(tm.logo)}" alt="">` : ""}<span class="nm">${tm ? esc(tm.name) : esc(feeder(m, slot))}</span><b class="sc">${sc}</b></div>`;
  };
  const both = m.teamAId && m.teamBId;
  const stt = live ? '<span class="live">🔴 Идёт сейчас</span>' : m.status === "finished" ? '<span class="fin">Завершён</span>' : "Ожидает";
  let ctl = "";
  const ED = { "": "авто", kurchatov: "Курчатов Баскет", supercup: "Суперкубок" };
  const ed = m.edition || "";
  if (!DISPLAY) ctl += `<button data-ed="${esc(m.id)}" title="Оформление табло для этой игры. При «На корт» оно включится само">Табло: ${ED[ed]}</button>`;
  if (!DISPLAY && both) {
    if (live) ctl += `<button class="ok" data-fin="1">✓ Зафиксировать счёт с табло</button><button data-stop="1">Снять</button>`;
    ctl += entryButtons(m);
    ctl += `<button data-edit="${esc(m.id)}" title="Ввести счёт и победителя вручную">✎</button>`;
  }
  ctl += protoButton(m);
  return `<div class="mc ${live ? "live" : ""}"><div class="lb"><span>${esc(m.label)}</span><span>${stt}</span></div>${row("A")}${row("B")}${ctl ? `<div class="ctl">${ctl}</div>` : ""}</div>`;
}

function renderTree() {
  const ms = T.matches || [];
  const auto = typeof renderPools === 'function' && renderPools();
  $('#scroll').hidden = !ms.length && auto;
  $('#emptyHint').hidden = ms.length > 0 || auto;
  $("#dTitle").textContent = T.title || "";
  const main = ms.filter((m) => m.id !== "3P");
  const rounds = Math.max(0, ...main.map((m) => m.round));
  const first = main.filter((m) => m.round === 1).length;
  let html = "";
  for (let r = 1; r <= rounds; r++) {
    const list = main.filter((m) => m.round === r).sort((a, b) => a.index - b.index);
    html += `<div class="round"><h4>${esc(list[0].label.split(" · ")[0])}</h4><div class="col">` + list.map((m) =>
      `<div class="mw ${m.index % 2 === 0 ? "top" : "bot"}">${card(m)}${m.nextMatchId ? '<i class="st"></i><i class="vl"></i>' : ""}${r > 1 ? '<i class="in"></i>' : ""}</div>`).join("") + `</div></div>`;
  }
  const tree = $("#tree");
  tree.className = "tree";
  tree.style.minHeight = Math.max(first, 1) * 118 + 30 + "px";
  tree.innerHTML = html;
  const m3 = ms.find((m) => m.id === "3P");
  $("#third").innerHTML = m3 ? `<div class="third" style="margin-left:${Math.max(0, rounds - 1) * 270 + 20}px"><h4>Матч за 3-е место</h4>${card(m3)}</div>` : "";
  if (DISPLAY && ms.length && !auto) fitDisplay();
}

/** Чистый режим: масштабируем сетку под окно (проектор, OBS). */
function fitDisplay() {
  const sc = $("#scroll"), tree = $("#tree");
  sc.style.overflow = "hidden";
  tree.style.transform = "none"; $("#third").style.transform = "none";
  const w = tree.scrollWidth + 20, h = tree.offsetHeight + $("#third").offsetHeight + 60;
  const k = Math.min((innerWidth - 40) / w, (innerHeight - 100) / h, 2);
  tree.style.transform = $("#third").style.transform = `scale(${k})`;
  $("#third").style.transformOrigin = "0 0";
  tree.style.marginBottom = -(tree.offsetHeight * (1 - k)) + "px";
  $("#third").style.marginBottom = -($("#third").offsetHeight * (1 - k)) + "px";
}
window.addEventListener('resize', () => { if (DISPLAY && T && $('#autoBracket').hidden && T.matches.length) fitDisplay(); });

function renderLive() {
  const bar = $("#liveBar"), m = T.activeMatchId && BS.tournamentMatches(T).find((x) => x.id === T.activeMatchId);
  bar.hidden = !m || DISPLAY;
  if (!m) return;
  const a = teamById(m.teamAId), b = teamById(m.teamBId), ls = liveScore(m) || { A: 0, B: 0 };
  bar.innerHTML = `<b>На табло: ${esc([m.time, m.label, m.gender].filter(Boolean).join(' · '))}</b><span>${esc(a ? a.name : "")} <b>${ls.A} : ${ls.B}</b> ${esc(b ? b.name : "")}</span><span class="sp" style="flex:1"></span>` +
    (S.match.mode !== "3x3" ? '<span class="small muted">формат на табло не 3×3</span>' : "") +
    `<button class="ok" data-fin="1">✓ Зафиксировать счёт с табло</button><button data-stop="1">Снять без результата</button>`;
}

function render() {
  BS.$$(".tabs [data-tab]").forEach((b) => b.classList.toggle("sel", b.dataset.tab === tab));
  $("#paneBracket").hidden = tab !== "bracket";
  $("#paneTeams").hidden = tab !== "teams" || DISPLAY;
  $("#paneSchedule").hidden = tab !== "schedule" || DISPLAY;
  if (tab === 'schedule' && typeof renderSchedule === 'function') renderSchedule();
  renderTree();
  renderLive();
  if (typeof renderTeamsPane === "function") renderTeamsPane();
}

BS.$$(".tabs [data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));

// ------------------------------------------------ действия
function finish() {
  const m = BS.tournamentMatches(T).find((x) => x.id === T.activeMatchId);
  const ls = m && liveScore(m);
  if (!ls) return;
  if (ls.A === ls.B) return BS.toast("Счёт равный — сначала доиграйте овертайм");
  const a = teamById(m.teamAId), b = teamById(m.teamBId);
  if (confirm(`Зафиксировать результат?\n${a.name} ${ls.A} : ${ls.B} ${b.name}`)) BS.act("tournamentFinish").catch(() => {});
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !T) return;
  if (b.dataset.proto !== undefined) location.assign(b.dataset.proto ? '/boxscore.html?match=' + encodeURIComponent(b.dataset.proto) : '/boxscore.html');
  else if (b.dataset.fin) finish();
  else if (b.dataset.stop) { if (confirm("Снять матч с табло без результата?")) BS.act("tournamentStop"); }
  else if (b.dataset.enter) enterMatch(b);
  else if (b.dataset.edit) openEdit(b.dataset.edit);
  else if (b.dataset.ed) {   // оформление табло для матча: авто → Курчатов → Суперкубок → авто
    const m = T.matches.find((x) => x.id === b.dataset.ed), order = ["", "kurchatov", "supercup"];
    BS.act("tournamentSetEdition", { matchId: m.id, edition: order[(order.indexOf(m.edition || "") + 1) % 3] }).catch(() => {});
  } else if (b.dataset.edAll != null) {
    if (confirm("Выставить оформление «" + (b.textContent || "") + "» всем играм сетки?")) BS.act("tournamentSetEdition", { matchId: "*", edition: b.dataset.edAll }).catch(() => {});
  }
});

async function enterMatch(button) {
  const id = button.dataset.match, current = T.activeMatchId ?? null;
  const busy = S.events.some(e => !e.undone && e.by !== 'system') || S.clock.game.running || S.clock.shot.running ||
    S.clock.game.remMs !== S.match.periodMin * 60000;
  let confirmed = false;
  if (current && current !== id && busy) {
    const pair = [S.teams.home.name, S.teams.away.name].join(' — ');
    confirmed = confirm(`На табло сейчас идёт ${pair}. Переключить на новый матч?`);
    if (!confirmed) return;
  }
  button.disabled = true;
  try {
    if (typeof flushTeamEdits === 'function') await flushTeamEdits();
    await BS.act('tournamentStart', {matchId:id, expectedActive:current, judge:true, confirmedSwitch:confirmed});
    location.assign(button.dataset.enter === 'stats' ? '/stats.html' : '/timer.html');
  } catch (_) { button.disabled = false; }
}

// ------------------------------------------------ ручной результат
function openEdit(id) {
  const m = BS.tournamentMatches(T).find((x) => x.id === id), a = teamById(m.teamAId), b = teamById(m.teamBId);
  editId = id;
  $("#dlgTitle").textContent = m.label;
  $("#dlgA").textContent = a.name; $("#dlgB").textContent = b.name;
  $("#dlgSA").value = m.scoreA || 0; $("#dlgSB").value = m.scoreB || 0;
  $("#dlgW").innerHTML = `<option value="">По счёту</option><option value="${esc(a.id)}">${esc(a.name)}</option><option value="${esc(b.id)}">${esc(b.name)}</option>`;
  $("#dlgW").value = m.winnerId || "";
  $("#dlg").showModal();
}
$("#dlgCancel").onclick = () => $("#dlg").close();
$("#dlgOk").onclick = () => {
  BS.act("tournamentSetResult", { matchId: editId, scoreA: +$("#dlgSA").value, scoreB: +$("#dlgSB").value, winnerId: $("#dlgW").value })
    .then(() => $("#dlg").close()).catch(() => {});
};
