(() => {
  const $ = BS.$;
  const entries = $("#entries");
  const svgNS = "http://www.w3.org/2000/svg";
  const measure = document.createElement("canvas").getContext("2d");
  const sides = ["home", "away"];
  const print = $("#print");
  let backgroundReady = false;
  const background = new Image();
  background.onload = () => { backgroundReady = true; print.disabled = $("#sheet").hasAttribute("hidden"); };
  background.onerror = () => { $("#notice").textContent = "Не удалось загрузить фон бланка."; };
  background.src = $("#blank").getAttribute("href");
  print.onclick = () => window.print();

  function draw(tag, attrs, content) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    entries.append(node);
    return node;
  }

  function text(x, y, value, width, size = 12, center = false) {
    if (value === "" || value == null) return;
    const string = String(value);
    const attrs = {x, y, "font-size": size};
    if (center) attrs["text-anchor"] = "middle";
    measure.font = size + "px Arial";
    if (measure.measureText(string).width > width) {
      attrs.textLength = width;
      attrs.lengthAdjust = "spacingAndGlyphs";
    }
    return draw("text", attrs, string);
  }

  function line(x1, y1, x2, y2) {
    draw("line", {x1, y1, x2, y2, stroke: "#222", "stroke-width": 1.4});
  }

  function minute(state, event) {
    return Math.max(1, Math.ceil((BS.periodLenMs(state, event.period) - event.clockMs) / 60000));
  }

  function roster(state, events, side, offset, warnings) {
    const team = state.teams[side];
    const details = state.match.rfb || {};
    const players = team.players || [];
    const active = events.filter(event => event.team === side);
    const firstEntries = new Set(active.filter(e => e.kind === "sub" && (e.in || e.playerIn != null)).map(e => e.playerIn != null ? e.playerIn : e.player));
    if (players.length > 12) warnings.add("В бланк помещаются 12 игроков на команду.");
    text(106, 176 + offset, team.name, 238);
    players.slice(0, 12).forEach((player, index) => {
      const y = 338 + offset + index * 17;
      text(47, y, player.license, 42, 10, true);
      text(73, y, BS.pname(player, true), 162, 11);
      text(248, y, player.num, 17, 11, true);
      if (player.starter || firstEntries.has(player.id)) text(268, y, "×", 15, 12, true);
      if (player.starter) draw("circle", {cx: 268, cy: y - 4, r: 6, fill: "none", stroke: "#222"});
      const fouls = active.filter(e => e.kind === "foul" && e.player === player.id && !e.coach);
      if (fouls.length > 5) warnings.add("У игрока больше пяти записей о фолах. Проверь журнал.");
      fouls.slice(0, 5).forEach((e, i) => text(287 + i * 15.5, y, e.ftype || "P", 14, 10, true));
    });
    const coachFouls = active.filter(e => e.kind === "foul" && e.coach);
    if (coachFouls.length) warnings.add("Фолы тренера и скамейки в бланке заполняются вручную.");
    text(169, 542 + offset, team.coach, 137, 10);
    text(169, 559 + offset, details[side + "Assistant"], 137, 10);
    for (let quarter = 1; quarter <= 4; quarter++) {
      const count = active.filter(e => e.kind === "foul" && !e.coach && Math.min(e.period, 4) === quarter).length;
      for (let i = 0; i < Math.min(count, 4); i++) {
        const x = (quarter % 2 ? 185 : 278) + i * 18.7;
        const y = (quarter < 3 ? 208 : 237) + offset;
        line(x + 2, y + 13, x + 15, y + 1);
        line(x + 2, y + 1, x + 15, y + 13);
      }
    }
    const timeouts = active.filter(e => e.kind === "timeout");
    const blocks = [timeouts.filter(e => e.period <= 2), timeouts.filter(e => e.period === 3 || e.period === 4),
      timeouts.filter(e => e.period > 4)];
    blocks.forEach((block, i) => {
      const limit = i === 0 ? 2 : 3;
      if (block.length > limit) warnings.add("Часть тайм-аутов требует ручной отметки.");
      block.slice(0, limit).forEach((e, k) => text(49 + k * 19.1, [219, 248, 285][i] + offset, minute(state, e), 17, 11, true));
    });
  }

  function runningScore(state, events, side, warnings) {
    let total = 0;
    const marks = new Map();
    for (const event of events) {
      if (event.team !== side) continue;
      if (event.kind === "adjust") {
        total += Number(event.value) || 0;
        warnings.add("Есть ручная правка счёта. Проверь отметки бросков в бланке.");
        for (const n of marks.keys()) if (n >= total) marks.delete(n);
      } else if (event.kind === "shot" && event.made) {
        total += event.pts;
        marks.set(total, event);
      }
    }
    if (total > 160 || [...marks.keys()].some(score => score > 160))
      warnings.add("Счёт превысил 160. Продолжение текущего счёта нужно оформить отдельно.");
    for (const [score, event] of marks) {
      if (!(score >= 1 && score <= 160)) continue;
      const column = Math.floor((score - 1) / 40);
      const x = (side === "home" ? 412 : 436.5) + column * 98.5;
      const y = 215 + ((score - 1) % 40) * 18.96;
      const jerseyX = x + (side === "home" ? -24 : 24);
      const player = BS.player(state, side, event.player);
      if (event.ft) draw("circle", {cx: x, cy: y, r: 4});
      else line(x - 9, y + 6, x + 9, y - 6);
      text(jerseyX, y + 4, player?.num, 20, 11, true);
      if (!player?.num) warnings.add("Есть попадание без номера игрока.");
      if (event.pts === 3 && player?.num)
        draw("ellipse", {cx: jerseyX, cy: y, rx: 9, ry: 7, fill: "none", stroke: "#222"});
    }
  }

  BS.connect((state, derived) => {
    const isFive = state.match.mode === "5x5";
    $("#sheet").toggleAttribute("hidden", !isFive);
    print.disabled = !isFive || !backgroundReady;
    entries.replaceChildren();
    if (!isFive) {
      $("#notice").textContent = "Этот бланк предназначен для 5×5.";
      return;
    }
    const warnings = new Set();
    const match = state.match;
    const rfb = match.rfb || {};
    const date = /^\d{4}-\d{2}-\d{2}$/.test(match.date) ? match.date.split("-").reverse().join(".") : match.date;
    text(106, 102, state.teams.home.name, 277);
    text(470, 102, state.teams.away.name, 291);
    text(107, 123, match.title, 310);
    text(58, 139, date, 107);
    text(229, 139, rfb.start, 45);
    text(70, 154, rfb.gameNo, 93);
    text(223, 154, match.venue, 194);
    ["crew", "ref1", "ref2"].forEach((key, i) => text(496, 123 + 15 * i, rfb[key], 258));
    ["scorer", "assistantScorer", "timer", "shotTimer"].forEach((key, i) =>
      text(196, 979 + 15 * i, rfb[key], 145, 10));
    for (const [i, side] of sides.entries()) {
      roster(state, derived.events, side, i === 0 ? 0 : 399, warnings);
      runningScore(state, derived.events, side, warnings);
      const byPeriod = derived.teams[side].periodScores;
      for (let period = 1; period <= 4; period++) {
        if (period <= state.clock.period) text(i === 0 ? 620 : 674, 979 + 13.6 * (period - 1), byPeriod[period] || 0, 24, 11, true);
      }
      if (state.clock.period > 4) {
        const overtime = Object.entries(byPeriod).reduce((sum, [p, points]) => +p > 4 ? sum + points : sum, 0);
        text(i === 0 ? 625 : 674, 1033, overtime, 24, 11, true);
      }
      text(i === 0 ? 594 : 729, 1053, derived.teams[side].score, 40, 12, true);
    }
    if (rfb.end && derived.teams.home.score !== derived.teams.away.score) {
      const winner = derived.teams.home.score > derived.teams.away.score ? "home" : "away";
      text(502, 1071, state.teams[winner].name, 251);
    }
    text(507, 1094, rfb.end, 64, 11);
    $("#notice").textContent = [...warnings].join(" ");
  });
})();
