/* Пульт плашек для /graphics.html (часть 1): общие помощники и верхний блок. Поля пишутся в STATE.graphics.sc (state.json).
   Верхний блок (#scTop) — кнопки эфира выбранного комплекта; редакторы (#scDesk) — sc-desk-b.js, логика — sc-desk-c.js. */
window.SCD = (() => {
  const $ = BS.$;
  const X = { root: $("#scDesk"), top: $("#scTop"), S: null, D: null };
  X.LIVE = [
    ["bug", "Табло матча"], ["schedule", "Расписание / Результаты"], ["result", "Превью матча / Итоговый счёт"],
    ["rosters2", "Составы двух команд"], ["roster1", "Состав одной команды"], ["judges", "Судейская бригада"],
    ["persona", "Персона / комментаторы"], ["intro", "Вводный титр"], ["groups", "Группы"], ["standings", "Итоговое положение"],
    ["timer", "Таймер перерыва"], ["refview", "Судейский просмотр"]
  ];
  X.ED_NAME = { supercup: "Суперкубок", kurchatov: "Курчатов Баскет" };
  X.get = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), X.S.graphics.sc);
  X.inp = (label, path, type = "text", extra = "") =>
    `<label class="sf"><span>${label}</span><input data-p="${path}" type="${type}" ${extra}></label>`;
  X.sel = (label, path, opts) =>
    `<label class="sf"><span>${label}</span><select data-p="${path}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`;
  X.tbl = (path, n) => Array.from({ length: n }, (_, i) => `<div class="srow"><span class="small muted" style="width:22px">${i + 1}</span>
    <input data-p="${path}.${i}.team" placeholder="Команда"><input data-p="${path}.${i}.val" placeholder="очки" style="width:80px;flex:0 0 80px"></div>`).join("");

  X.top.innerHTML = `
    <div class="row panel-head"><h2>Плашки в эфир</h2><span id="scEdName" class="small muted"></span></div>
    <div id="scLive" class="live-grid"></div>
    <div class="row"><button id="scFinish"></button><span id="scFinState" class="small muted"></span></div>
    <div class="small muted">Вывод: /gt-overlay.html (Browser Source в vMix, 1920×1080 или 3840×2160). «Снять всё» (Esc) убирает плашки с анимацией выхода.</div>`;
  return X;
})();
