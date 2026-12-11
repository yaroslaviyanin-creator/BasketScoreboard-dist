/* Пульт титровальщика: «Игра для титров». Меняет только graphics.selectedMatchId, табло судей не трогает. */
(function () {
  const $ = (id) => document.getElementById(id), esc = BS.esc;
  let S = null, court = "", html = "";
  const label = (m, teams) => {
    const nm = (id, hint) => (teams.get(id) || hint || "?");
    const a = nm(m.teamAId, m.hintA), b = nm(m.teamBId, m.hintB), fin = m.status === "finished";
    const head = [m.time, m.court].filter(Boolean).join(" · ");
    const game = fin ? `${a} ${m.scoreA}:${m.scoreB} ${b} (Сыгран)` : `${a} — ${b}${m.label ? " · " + m.label : ""}`;
    return (head ? head + " · " : "") + game;
  };
  function render() {
    const tr = S.tournament || {}, sel = S.graphics.selectedMatchId || "";
    const teams = new Map((tr.teams || []).map((t) => [t.id, t.name]));
    const all = (tr.schedule || []).filter((m) => m.kind !== "ceremony" && m.teamAId && m.teamBId)
      .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
    const bracket = (tr.matches || []).filter((m) => m.teamAId && m.teamBId);
    const courts = [...new Set(all.map((m) => m.court).filter(Boolean))];
    const cs = $("gmCourt"), ch = '<option value="">Все</option>' + courts.map((c) => `<option>${esc(c)}</option>`).join("");
    if (cs.dataset.h !== ch) { cs.innerHTML = ch; cs.dataset.h = ch; }
    cs.value = court;
    const shown = (m) => !court || m.court === court || m.id === sel;
    const live = S.teams ? ` — ${S.teams.home.name} : ${S.teams.away.name}` : "";
    let h = `<option value="">● Текущий матч на табло (Live)${esc(live)}</option>`;
    h += all.filter(shown).map((m) => `<option value="${esc(m.id)}">${esc(label(m, teams))}</option>`).join("");
    if (bracket.length) h += '<optgroup label="Сетка плей-офф">' + bracket.map((m) => `<option value="${esc(m.id)}">${esc(m.label + " · " + label({ ...m, time: "", court: "" }, teams))}</option>`).join("") + "</optgroup>";
    const sc = $("gmMatch");
    if (h !== html) { sc.innerHTML = h; html = h; }
    sc.value = sel;
    if (sc.value !== sel) sc.value = "";
    const on = !!sel && sc.value === sel;
    $("gmBadge").hidden = $("gmLive").hidden = !on;
    $("gfxMatch").style.outline = on ? "2px solid #e8b25c" : "";
  }
  const set = (id) => BS.act("graphicsMatch", { id: id || null }).catch(() => {});
  $("gmMatch").onchange = (e) => set(e.target.value);
  $("gmLive").onclick = () => set("");
  $("gmCourt").onchange = (e) => { court = e.target.value; if (S) render(); };
  BS.connect((st) => { S = st; render(); });
})();
