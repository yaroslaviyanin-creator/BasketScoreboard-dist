/* Общий код всех страниц: связь с сервером, часы, подсчёт статистики. */
(function () {
  const BS = (window.BS = {});
  BS.state = null;
  BS.offset = 0; // серверное время − локальное
  BS.online = false;

  BS.now = () => Date.now() + BS.offset;

  // Оформление: в state — supercup | kurchatov (старые cup/super читаются как kurchatov/supercup).
  // CSS табло использует html[data-edition=super|cup], поэтому наружу отдаём «super» или «cup».
  BS.normEdition = (v) => (v === "super" || v === "supercup" ? "supercup" : "kurchatov");
  BS.tabloEdition = (st) => (BS.normEdition(st.settings && st.settings.edition) === "supercup" ? "super" : "cup");
  // какие плашки есть в каждом комплекте (нет макета — нет плашки); общий список для вывода и пульта
  BS.PLATES = {
    supercup: ["intro", "rosters2", "roster1", "bug", "schedule", "result", "persona", "timer", "refview", "groups", "standings"],
    kurchatov: ["bug", "schedule", "result", "judges", "rosters2", "persona", "intro", "refview", "groups"]
  };
  BS.graphicsEdition = (st) => BS.normEdition(st.graphics && st.graphics.edition || "supercup");

  // ------------------------------------------------------------ связь
  BS.connect = function (onState) {
    let es;
    const open = () => {
      es = new EventSource("/api/stream");
      es.onmessage = (m) => {
        const d = JSON.parse(m.data);
        BS.offset = d.now - Date.now();
        BS.state = d.state;
        BS.derived = BS.derive(d.state);
        setOnline(true);
        BS.applyTheme(d.state);
        document.documentElement.dataset.edition = BS.tabloEdition(d.state);
        onState && onState(d.state, BS.derived);
      };
      es.onerror = () => {
        setOnline(false);
        es.close();
        setTimeout(open, 1000);
      };
    };
    open();
  };

  function setOnline(v) {
    BS.online = v;
    document.documentElement.classList.toggle("offline", !v);
    const el = document.getElementById("conn");
    if (el) {
      el.textContent = v ? "● связь есть" : "● нет связи с сервером";
      el.className = v ? "conn ok" : "conn bad";
    }
  }

  BS.act = async function (type, payload) {
    const r = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ type }, payload || {})),
    });
    const j = await r.json();
    if (j.error) {
      BS.toast && BS.toast("Ошибка: " + j.error);
      throw new Error(j.error);
    }
    return j.result;
  };
  BS.clock = (op, extra) => BS.act("clock", Object.assign({ op }, extra || {}));
  BS.event = (ev) => BS.act("event", { event: ev });
  BS.patch = (path, value) => BS.act("patch", { path, value });
  BS.set = (path, value) => BS.act("set", { path, value });

  BS.post = async function (url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  };

  BS.fileToDataURL = (file) =>
    new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });

  BS.upload = async function (file, sub, name) {
    const data = await BS.fileToDataURL(file);
    const j = await BS.post("/api/upload", { name: name || file.name, data, sub: sub || "" });
    return j.path;
  };

  // ------------------------------------------------------------ тема
  BS.applyTheme = function (st) {
    const id = (st.settings && st.settings.theme) || "default";
    let link = document.getElementById("theme-css");
    if (!link) return;
    const href = "/themes/" + encodeURIComponent(id) + "/theme.css";
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
    const root = document.documentElement.style;
    root.setProperty("--home", st.teams.home.color || "#d6262f");
    root.setProperty("--away", st.teams.away.color || "#1f5fd6");
    root.setProperty("--home2", st.teams.home.color2 || "#fff");
    root.setProperty("--away2", st.teams.away.color2 || "#fff");
  };

  // ------------------------------------------------------------ часы
  BS.rem = function (c) {
    if (!c.running) return c.remMs;
    return Math.max(0, c.remMs - (BS.now() - c.startAt));
  };

  BS.fmtGame = function (ms) {
    if (ms >= 60000) {
      const s = Math.ceil(ms / 1000);
      return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }
    const t = Math.floor(Math.max(0, ms) / 100);
    return String(Math.floor(t / 10)).padStart(2, "0") + "." + (t % 10);   // СС.д, например 04.2
  };
  BS.fmtGameFull = function (ms) {
    const s = Math.ceil(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  };
  BS.fmtShot = function (ms) {
    if (ms <= 0) return "0";
    if (ms < 5000) return (Math.floor(ms / 100) / 10).toFixed(1);
    return String(Math.ceil(ms / 1000));
  };
  BS.fmtMin = function (ms) {
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };

  BS.regularPeriods = (st) => (st.match.mode === "3x3" ? 1 : 4);
  BS.periodLenMs = function (st, p) {
    const m = st.match;
    return Math.round((p <= BS.regularPeriods(st) ? +m.periodMin : +m.otMin) * 60000);
  };
  BS.isOT = (st) => st.clock.period > BS.regularPeriods(st);

  /** Короткая подпись периода: «1», «4», «ОТ», «ОТ2». */
  BS.periodShort = function (st) {
    const p = st.clock.period, reg = BS.regularPeriods(st);
    if (p <= reg) return st.match.mode === "3x3" ? "" : String(p);
    const n = p - reg;
    return n === 1 ? "ОТ" : "ОТ" + n;
  };
  BS.periodLong = function (st) {
    const p = st.clock.period, reg = BS.regularPeriods(st);
    if (p <= reg) return st.match.mode === "3x3" ? "Основное время" : p + "-я четверть";
    const n = p - reg;
    return n === 1 ? "Овертайм" : n + "-й овертайм";
  };

  BS.gameElapsedNow = function (st) {
    const p = st.clock.period;
    let t = 0;
    for (let i = 1; i < p; i++) t += BS.periodLenMs(st, i);
    const ln = BS.periodLenMs(st, p);
    if (ln <= 0) {
      const g = st.clock.game;
      return t + (g.otElapsed || 0) + (g.running ? Math.max(0, BS.now() - g.startAt) : 0);
    }
    return t + Math.max(0, ln - BS.rem(st.clock.game));
  };

  /** Источник времени атаки: внешний TXT (OCR) или встроенный таймер. */
  BS.shotIsTxt = (st) => st.settings.shotSource === "txt";
  /** Остаток атаки в мс (для OCR — значение из файла). */
  BS.shotMs = function (st) {
    if (BS.shotIsTxt(st)) {
      const v = st.settings.shotTxtValue;
      return v == null ? 0 : Math.round(v * 1000);
    }
    return BS.rem(st.clock.shot);
  };
  /** Текст атаки для табло: из OCR как есть (12, 4.2), иначе встроенный формат. */
  BS.shotText = function (st) {
    if (BS.shotIsTxt(st)) {
      const v = st.settings.shotTxtValue;
      return v == null ? "" : Number.isInteger(v) ? String(v) : v.toFixed(1);
    }
    return BS.fmtShot(BS.rem(st.clock.shot));
  };
  /** Состояние OCR для индикаторов: {cls: ok|warn|bad, text}. */
  BS.shotOcrState = function (st) {
    const s = st.settings;
    if (!BS.shotIsTxt(st)) return { cls: "off", text: "Встроенный таймер" };
    if (s.shotTxtStatus === "ok") return { cls: "ok", text: s.shotTxtValue == null ? "OCR: файл активен, атака выключена" : "OCR: файл активен" };
    if (s.shotTxtStatus === "stale") return { cls: "warn", text: "OCR: нет обновления больше 2 с" };
    if (s.shotTxtStatus === "error") return { cls: "bad", text: "OCR: ошибка пути или значения" };
    return { cls: "warn", text: "OCR: ожидание файла" };
  };

  /** Показывать ли время атаки (FIBA: выключается, когда игрового времени меньше). */
  BS.shotVisible = function (st) {
    if (BS.shotIsTxt(st)) return st.settings.shotTxtValue != null && st.settings.shotTxtStatus !== "error";
    const g = BS.rem(st.clock.game), s = BS.rem(st.clock.shot);
    if (st.clock.shot.remMs === 0 && !st.clock.shot.expiredAt) return false; // выключено вручную
    if (BS.periodLenMs(st, st.clock.period) <= 0) return true;
    return !(g > 0 && s - g > 50);
  };

  // ------------------------------------------------------------ игроки
  BS.player = function (st, team, id) {
    return (st.teams[team].players || []).find((p) => p.id === id) || null;
  };
  BS.pname = function (p, full) {
    if (!p) return "";
    if (full) return ((p.first || "") + " " + (p.last || "")).trim();
    return p.last || p.first || "";
  };
  BS.other = (t) => (t === "home" ? "away" : "home");

  BS.SHOTS = {
    "5x5": [
      { key: "ft", pts: 1, ft: true, label: "ШТР" },
      { key: "p2", pts: 2, label: "2 очка" },
      { key: "p3", pts: 3, label: "3 очка" },
    ],
    "3x3": [
      { key: "ft", pts: 1, ft: true, label: "ШТР" },
      { key: "p1", pts: 1, label: "1 очко" },
      { key: "p2", pts: 2, label: "2 очка" },
    ],
  };
  BS.shotKey = (ev) => (ev.ft ? "ft" : "p" + ev.pts);

  BS.FOUL_TYPES = { P: "Персональный", T: "Технический", U: "Неспортивный", D: "Дисквалиф." };

  function emptyLine() {
    return {
      pts: 0, ft_m: 0, ft_a: 0, p1_m: 0, p1_a: 0, p2_m: 0, p2_a: 0, p3_m: 0, p3_a: 0,
      oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, tf: 0, uf: 0, df: 0,
      drawn: 0, fastPts: 0, ms: 0, pm: 0, onCourt: false, since: 0,
    };
  }
  BS.emptyLine = emptyLine;

  /**
   * Полный пересчёт статистики из журнала событий (отменённые не учитываются).
   * Отмена любого события автоматически исправляет счёт, фолы, минуты и +/−.
   */
  BS.derive = function (st) {
    const mode = st.match.mode;
    const reg = BS.regularPeriods(st);
    const curP = st.clock.period;
    const D = { teams: {}, events: [] };
    for (const t of ["home", "away"]) {
      const players = {};
      for (const p of st.teams[t].players || []) players[p.id] = emptyLine();
      D.teams[t] = {
        score: 0, line: emptyLine(), players, onCourt: [],
        foulsPeriod: 0, foulsTotal: 0, timeoutsUsed: 0, timeoutsLeft: 0, bonus: false,
        periodScores: {}, lastScore: null,
      };
    }
    const court = { home: new Set(), away: new Set() };
    const foulBlock = (p) => (mode === "3x3" ? 0 : Math.min(p, 4));
    const toBlock = (p) => (mode === "3x3" ? 0 : p <= 2 ? "h1" : p <= 4 ? "h2" : "ot" + p);
    const curFoulBlock = foulBlock(curP), curToBlock = toBlock(curP);

    for (const ev of st.events) {
      if (ev.undone) continue;
      D.events.push(ev);
      const T = D.teams[ev.team];
      if (!T) continue;
      const pl = ev.player != null ? T.players[ev.player] : null;
      switch (ev.kind) {
        case "shot": {
          const k = BS.shotKey(ev);
          const tgt = [T.line].concat(pl ? [pl] : []);
          for (const L of tgt) {
            if (ev.fastBreak && ev.made) L.fastPts += ev.pts;
            L[k + "_a"]++;
            if (ev.made) {
              L[k + "_m"]++;
              L.pts += ev.pts;
            }
          }
          if (ev.made) {
            T.score += ev.pts;
            T.periodScores[ev.period] = (T.periodScores[ev.period] || 0) + ev.pts;
            T.lastScore = ev;
            for (const id of court[ev.team]) if (T.players[id]) T.players[id].pm += ev.pts;
            const O = BS.other(ev.team);
            for (const id of court[O]) if (D.teams[O].players[id]) D.teams[O].players[id].pm -= ev.pts;
          }
          break;
        }
        case "reb":
          for (const L of [T.line].concat(pl ? [pl] : [])) L[ev.off ? "oreb" : "dreb"]++;
          break;
        case "ast": case "stl": case "blk": case "tov":
          for (const L of [T.line].concat(pl ? [pl] : [])) L[ev.kind]++;
          break;
        case "foul":
          if (ev.drawnBy) {
            const other = D.teams[BS.other(ev.team)];
            other.line.drawn++;
            if (other.players[ev.drawnBy]) other.players[ev.drawnBy].drawn++;
          }
          for (const L of [T.line].concat(pl ? [pl] : [])) {
            L.pf++;
            if (ev.offensive) L.tov++;
            if (ev.ftype === "T") L.tf++;
            if (ev.ftype === "U" || ev.ftype === "D") L.uf++;
            if (ev.ftype === "D") L.df++;
          }
          if (!ev.coach) {
            T.foulsTotal++;
            if (foulBlock(ev.period) === curFoulBlock) T.foulsPeriod++;
          }
          break;
        case "timeout":
          if (toBlock(ev.period) === curToBlock) T.timeoutsUsed++;
          break;
        case "adjust":
          T.score += ev.value || 0;
          T.periodScores[ev.period] = (T.periodScores[ev.period] || 0) + (ev.value || 0);
          break;
        case "sub": {
          // новый формат: одно событие {player: ушёл, playerIn: вышел}; старый: {player, in: true|false}
          const outId = ev.playerIn != null ? ev.player : (ev.in ? null : ev.player);
          const inId = ev.playerIn != null ? ev.playerIn : (ev.in ? ev.player : null);
          const po = outId != null ? T.players[outId] : null;
          const pi = inId != null ? T.players[inId] : null;
          if (po && po.onCourt) {
            po.onCourt = false;
            po.ms += Math.max(0, ev.gameMs - po.since);
            court[ev.team].delete(outId);
          }
          if (pi && !pi.onCourt) {
            pi.onCourt = true;
            pi.since = ev.gameMs;
            court[ev.team].add(inId);
          }
          break;
        }
      }
    }
    for (const t of ["home", "away"]) {
      const T = D.teams[t];
      T.onCourt = [...court[t]];
      if (mode === "3x3") {
        T.timeoutsLeft = Math.max(0, 1 - T.timeoutsUsed);
        // FIBA 3×3: 7–9 командных фолов — 2 штрафных, с 10-го — 2 штрафных и владение
        T.bonusLevel = T.foulsTotal >= 10 ? 2 : T.foulsTotal >= 7 ? 1 : 0;
        T.bonus = T.bonusLevel > 0;
        T.fouls = T.foulsTotal;
      } else {
        const allowed = curP <= 2 ? 2 : curP <= 4 ? 3 : 1;
        T.timeoutsLeft = Math.max(0, allowed - T.timeoutsUsed);
        T.bonus = T.foulsPeriod >= 4;
        T.bonusLevel = T.bonus ? 1 : 0;
        T.fouls = T.foulsPeriod;
      }
      for (const id in T.players) {
        const L = T.players[id];
        // 3×3: по числу персональных фолов игрок не выбывает, только D или 2 U / 2 T
        L.fouledOut = (mode === "5x5" && L.pf >= 5) || (mode === "3x3" && L.df >= 1) || L.uf >= 2 || L.tf >= 2;
      }
    }
    if (mode === "3x3") {
      // Итоги 3×3: игра до scoreLimit; в овертайме побеждает первый, набравший 2 очка сверх счёта на начало ОТ.
      const limit = +st.match.scoreLimit || 21;
      const inOT = curP > reg;
      const otStart = { home: 0, away: 0 }, otPts = { home: 0, away: 0 };
      for (const t of ["home", "away"]) {
        const ps = D.teams[t].periodScores;
        for (const k in ps) {
          if (+k <= reg) otStart[t] += ps[k];
          else otPts[t] += ps[k];
        }
      }
      const sc = { home: D.teams.home.score, away: D.teams.away.score };
      const leader = sc.home === sc.away ? null : sc.home > sc.away ? "home" : "away";
      let winner = null, reason = "", needOT = false;
      if (inOT) {
        const hit = ["home", "away"].filter((t) => otPts[t] >= 2);
        if (hit.length) { winner = hit.length === 1 ? hit[0] : (otPts.home >= otPts.away ? "home" : "away"); reason = "ot"; }
      } else {
        const hit = ["home", "away"].filter((t) => sc[t] >= limit);
        if (hit.length) { winner = hit.length === 1 ? hit[0] : leader; reason = "limit"; }
        else if (BS.periodLenMs(st, 1) > 0 && st.clock.game.remMs === 0 && !st.clock.game.running) {
          if (leader) { winner = leader; reason = "time"; } else needOT = true;
        }
      }
      D.m3 = {
        limit, inOT, otStart, otPts, winner, reason, needOT,
        targetScore: inOT ? Math.max(otStart.home, otStart.away) + 2 : limit,
        otTarget: { home: otStart.home + 2, away: otStart.away + 2 },
      };
    }
    D.mode = mode;
    return D;
  };

  /** Минуты игрока «сейчас» (с учётом идущего времени). */
  BS.liveMs = function (st, L) {
    if (!L) return 0;
    return L.ms + (L.onCourt ? Math.max(0, BS.gameElapsedNow(st) - L.since) : 0);
  };

  BS.fgOf = function (L, mode) {
    // броски с игры: 5x5 — 2+3, 3x3 — 1+2
    const a = mode === "3x3" ? ["p1", "p2"] : ["p2", "p3"];
    const m = L[a[0] + "_m"] + L[a[1] + "_m"], t = L[a[0] + "_a"] + L[a[1] + "_a"];
    return { m, a: t, pct: t ? Math.round((m * 100) / t) : 0 };
  };
  BS.pct = (m, a) => (a ? Math.round((m * 100) / a) + "%" : "—");
  BS.reb = (L) => L.oreb + L.dreb;

  /** Лидеры по показателю: [{team, player, value}] */
  BS.leaders = function (st, D, key, team, n) {
    const out = [];
    for (const t of team ? [team] : ["home", "away"]) {
      for (const p of st.teams[t].players || []) {
        const L = D.teams[t].players[p.id];
        if (!L) continue;
        const v = key === "reb" ? BS.reb(L) : L[key];
        if (v > 0) out.push({ team: t, player: p, value: v, line: L });
      }
    }
    out.sort((a, b) => b.value - a.value);
    return out.slice(0, n || 3);
  };

  // ------------------------------------------------------------ события для анимаций
  /** Вызывает cb для каждого нового (не отменённого) события. При первом вызове — только запоминает. */
  BS.eventWatcher = function () {
    let lastId = null;
    return function (st, cb) {
      const evs = st.events;
      const maxId = evs.length ? evs[evs.length - 1].id : 0;
      if (lastId === null) {
        lastId = maxId;
        return;
      }
      if (maxId < lastId) lastId = maxId; // новая игра
      for (const ev of evs) if (ev.id > lastId && !ev.undone) cb(ev);
      lastId = maxId;
    };
  };

  /** Баннер «матч из турнирной сетки» с кнопкой фиксации счёта (timer.html, stats.html). */
  BS.tournamentMatches = (tr) => [...(tr.matches || []), ...(tr.schedule || [])];
  BS.fixtureRows = (st) => {
    const tr = st.tournament || {}, ms = tr.schedule || [];
    const sortKey = (m) => m.date + 'T' + m.time;
    const active = ms.find(m => m.id === tr.activeMatchId);
    const teams = new Map((tr.teams || []).map(t => [t.id, t.name || t.short || '']));
    return ms.filter(m => m.kind !== 'ceremony' && (m.status === 'finished' || (m.status === 'pending' && (!active || sortKey(m) >= sortKey(active)))))
      .sort((a,b) => sortKey(a).localeCompare(sortKey(b)))
      .map(m => ({mid:m.id, a:teams.get(m.teamAId) || m.hintA || 'Команда 1', b:teams.get(m.teamBId) || m.hintB || 'Команда 2',
        date:m.date, time:m.time, gender:m.gender, stage:m.label, done:m.status === 'finished',
        score:m.status === 'finished' ? m.scoreA + ':' + m.scoreB : ''}));
  };
  /** Данные титров: выбранная игра из расписания (graphics.selectedMatchId) или Live. «Табло матча» всегда берёт живые st/D. */
  BS.gfxView = function (st, D) {
    const g = st.graphics || {}, tr = st.tournament || {}, id = g.selectedMatchId;
    const m = id && id !== tr.activeMatchId && BS.tournamentMatches(tr).find((x) => x.id === id);
    if (!m) return { st, D, S: g.sc, sel: null };
    const dir = (tid, hint) => {
      const t = (tr.teams || []).find((x) => x.id === tid) || {};
      return { name: t.name || hint || "", short: t.short || "", color: t.color || "#d6262f", color2: t.numColor || "#ffffff",
        logo: t.logo || "", coach: t.coach || "", city: t.city || "", players: t.players || [] };
    };
    const fin = m.status === "finished";
    const teams = { home: dir(m.teamAId, m.hintA), away: dir(m.teamBId, m.hintB) };
    const view = Object.assign({}, st, { teams, match: Object.assign({}, st.match, {
      time: m.time || "", date: m.date || "", venue: m.court || "", stage: m.label || "", gender: m.gender || "", finished: fin }) });
    const line = (v) => ({ score: fin ? +v || 0 : 0, fouls: 0 });
    const VD = Object.assign({}, D, { teams: { home: line(m.scoreA), away: line(m.scoreB) } });
    const sc = g.sc;
    const S = Object.assign({}, sc, {
      result: Object.assign({}, sc.result, { stage: m.label || "", gender: m.gender || "", cityHome: "", cityAway: "" }),
      rosters: Object.assign({}, sc.rosters, { stage: m.label || "", cityHome: "", cityAway: "" }) });
    return { st: view, D: VD, S, sel: m };
  };
  BS.matchSlot = (st) => st.match.time ? [st.match.stage, st.match.gender, st.match.time].filter(Boolean).join(' · ') : '';
  BS.tournamentBanner = function (st, D, el) {
    const tr = st.tournament, m = tr && tr.activeMatchId && BS.tournamentMatches(tr).find((x) => x.id === tr.activeMatchId);
    el.hidden = !m;
    if (!m) return;
    const sd = tr.activeSides || {};
    const h = D.teams.home.score, a = D.teams.away.score;
    const key = m.id + "|" + h + "|" + a;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.innerHTML = '<b>Турнир · ' + BS.esc([m.time, m.label, m.gender, m.court].filter(Boolean).join(' · ')) + '</b><span>' + BS.esc(st.teams.home.name) + ' <b>' + h + ' : ' + a + '</b> ' +
      BS.esc(st.teams.away.name) + '</span><span style="flex:1"></span><button class="ok">✓ Зафиксировать счёт в сетке</button>';
    el.querySelector("button").onclick = () => {
      if (h === a) return BS.toast("Счёт равный — сначала доиграйте овертайм");
      if (confirm("Зафиксировать результат в турнирной сетке?\n" + st.teams.home.name + " " + h + " : " + a + " " + st.teams.away.name)) BS.act("tournamentFinish").catch(() => {});
    };
  };

  // ------------------------------------------------------------ мелочи
  BS.esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  BS.$ = (sel, root) => (root || document).querySelector(sel);
  BS.$$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  BS.uid = () => Math.random().toString(36).slice(2, 9);

  BS.toast = function (text) {
    let el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2200);
  };

  /** Описание события для журналов. */
  BS.describe = function (st, ev) {
    const team = st.teams[ev.team];
    const p = ev.player ? BS.player(st, ev.team, ev.player) : null;
    const who = p ? "#" + p.num + " " + BS.pname(p) : team ? team.short || team.name : "";
    switch (ev.kind) {
      case "shot": {
        const lbl = ev.ft ? "штрафной" : ev.pts + "-очк.";
        return (ev.made ? "+" + ev.pts + " " : "мимо ") + [lbl, ev.style, ev.fastBreak && "быстрый прорыв"].filter(Boolean).join(" · ") + " — " + who;
      }
      case "reb": return (ev.off ? "подбор в атаке" : "подбор в защите") + " — " + who;
      case "ast": return "передача — " + who;
      case "stl": return "перехват — " + who;
      case "blk": return "блок — " + who;
      case "tov": return ["потеря", ev.reason].filter(Boolean).join(" · ") + " — " + who;
      case "foul": return (ev.offensive ? "фол в нападении " : "фол ") + (ev.ftype && ev.ftype !== "P" ? "(" + ev.ftype + ") " : "") + "— " + (ev.coach ? "тренер " + (team.short || "") : who);
      case "sub": {
        if (ev.playerIn != null) {
          const pin = BS.player(st, ev.team, ev.playerIn);
          const nm = (q) => (q ? "#" + q.num + " " + BS.pname(q) : "?");
          return "⇄ замена: ▼ " + nm(p) + " → ▲ " + nm(pin);
        }
        return (ev.in ? "▲ на площадку" : "▼ с площадки") + " — " + who;
      }
      case "timeout": return "тайм-аут — " + (team.short || team.name);
      case "adjust": return "правка счёта " + (ev.value > 0 ? "+" : "") + ev.value + " — " + (team.short || team.name);
      default: return ev.kind;
    }
  };

  BS.evTime = function (st, ev) {
    const reg = BS.regularPeriods(st);
    const p = ev.period <= reg ? (st.match.mode === "3x3" ? "" : ev.period + "Ч ") : "ОТ" + (ev.period - reg > 1 ? ev.period - reg : "") + " ";
    if (BS.periodLenMs(st, ev.period) <= 0) return p.trim();   // овертайм 3×3 идёт без обратного отсчёта
    return p + (ev.clockMs < 60000 ? BS.fmtGame(ev.clockMs) : BS.fmtGameFull(ev.clockMs));
  };

  /** Масштабирование «сцены» фиксированного размера под окно. */
  BS.fitStage = function (stage, w, h, mode) {
    const fit = () => {
      const sx = window.innerWidth / w, sy = window.innerHeight / h;
      const s = mode === "stretch" ? null : Math.min(sx, sy);
      stage.style.width = w + "px";
      stage.style.height = h + "px";
      if (s === null) stage.style.transform = `scale(${sx},${sy})`;
      else {
        const ox = (window.innerWidth - w * s) / 2, oy = (window.innerHeight - h * s) / 2;
        stage.style.transform = `translate(${ox}px,${oy}px) scale(${s})`;
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return fit;
  };
})();
