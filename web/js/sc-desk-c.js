/* Пульт плашек (часть 3): остальные редакторы и синхронизация полей с STATE. */
(() => {
  const X = window.SCD, $ = BS.$, { inp, sel } = X;
  X.root.insertAdjacentHTML("beforeend", `
    <details><summary>Составы, табло, вводный титр и таймер</summary><div class="grp">
      ${inp("Составы: стадия (в центре)", "rosters.stage")}${inp("Город команды 1", "rosters.cityHome")}${inp("Город команды 2", "rosters.cityAway")}
      ${sel("Состав одной команды", "rosters.team", [["home", "Команда 1 (слева)"], ["away", "Команда 2 (справа)"]])}
      ${inp("Табло матча: подпись", "bug.caption")}
      ${inp("Вводный титр: город", "intro.city")}${inp("Дата", "intro.date")}${inp("Группы (через ;)", "intro.tags")}
      <label class="sf wide"><span>Вводный титр: заголовок (строки как в макете)</span><textarea data-p="intro.title" rows="4"></textarea></label>
      ${inp("Таймер: подпись", "timer.label")}${inp("Таймер: секунд", "timer.seconds", "number", 'min="0"')}
      <div class="row"><button id="scTStart">Запустить / продолжить</button><button id="scTPause">Пауза</button><button id="scTReset">Сбросить</button><span id="scTNow" class="small muted"></span></div>
      </div></details>
    <details open><summary>Судейский просмотр</summary><div class="grp">
      <p class="small muted wide">Показывайте, пока судьи проверяют эпизод. Плашка не закрывает табло матча.</p>
      ${inp('Своя причина (необязательно)', 'refview.title')}${inp('Фото (необязательный URL)', 'refview.photo')}
      <div class="row wide">${['Проверка броска (1/2 очка)', 'Проверка фола', 'Время / сирена', 'Спорный эпизод'].map((reason) => `<button type="button" data-review="${reason}">${reason}</button>`).join('')}</div>
      <div class="row wide"><button type="button" id="scReviewToggle">Показать просмотр</button><span id="scReviewState" class="small muted"></span></div>
    </div></details>
    <details><summary>Курчатов Баскет: тексты и масштаб</summary><div class="grp">
      ${inp("Масштаб плашек, % (100 = половина ширины экрана)", "kb.scale", "number", 'min="30" max="200"')}
      ${inp("Заголовок «Результаты»", "kb.resultsTitle")}${inp("Заголовок «Судейская бригада»", "kb.judgesTitle")}
      ${inp("Заголовок «Составы команд»", "kb.rostersTitle")}${inp("Подпись комментаторов", "kb.commentTitle")}</div></details>`);

  X.timerLeftMs = () => {
    const t = X.S.graphics.sc.timer;
    return t.until ? Math.max(0, t.until - BS.now()) : (t.pausedMs > 0 ? t.pausedMs : (t.seconds || 0) * 1000);
  };
  X.sync = function () {
    const S = X.S, D = X.D;
    if (!S || !S.graphics.sc) return;
    const sc = S.graphics.sc, ed = BS.graphicsEdition(S), avail = BS.PLATES[ed];
    const reviewOn = avail.includes('refview') && sc.live.includes('refview');
    const reviewToggle = $('#scReviewToggle');
    reviewToggle.textContent = reviewOn ? 'Снять просмотр' : 'Показать просмотр';
    reviewToggle.classList.toggle('primary', reviewOn);
    reviewToggle.disabled = !BS.online || !avail.includes('refview');
    $('#scReviewState').textContent = reviewOn ? '● В эфире' : 'Не в эфире';
    X.root.querySelectorAll('[data-review]').forEach((b) => {
      b.disabled = reviewToggle.disabled;
      b.setAttribute('aria-pressed', String(sc.refview.title === b.dataset.review));
      b.classList.toggle('primary', sc.refview.title === b.dataset.review);
    });
    $("#scEdName").textContent = "Комплект: " + X.ED_NAME[ed];
    document.querySelectorAll("[data-ed]").forEach((b) => b.classList.toggle("primary", b.dataset.ed === ed));
    $("#scLive").innerHTML = X.LIVE.map(([id, name]) => {
      const ok = avail.includes(id), on = sc.live.includes(id) && ok;
      return `<button data-live="${id}" class="${on ? "primary" : ""}" ${BS.online && ok ? "" : "disabled"} title="${ok ? "" : "Нет такого макета в комплекте «" + X.ED_NAME[ed] + "»"}">${on ? "● " : ""}${name}</button>`;
    }).join("");
    X.root.querySelectorAll("[data-p]").forEach((el) => {
      if (el === document.activeElement) return;
      const v = X.get(el.dataset.p);
      if (el.type === "checkbox") el.checked = !!v;
      else if (el.value !== String(v == null ? "" : v)) el.value = v == null ? "" : v;
    });
    for (const [key, box] of [["referees", "#scRefBtns"], ["commentators", "#scComBtns"]]) {
      const list = sc[key] || [];
      const ta = X.root.querySelector(`[data-list="${key}"]`);
      if (ta !== document.activeElement) ta.value = list.map((p) => (p.role ? p.name + " | " + p.role : p.name)).join("\n");
      const html = list.map((p, i) => `<button data-who="${key}:${i}">${BS.esc(p.name)}</button>`).join("");
      if ($(box).dataset.h !== html) { $(box).innerHTML = html || '<span class="small muted">Список пуст</span>'; $(box).dataset.h = html; }
    }
    const fin = !!S.match.finished;
    $("#scFinish").textContent = fin ? "Матч завершён · отменить" : "Завершить матч";
    $("#scFinish").classList.toggle("primary", fin);
    $("#scFinState").textContent = fin ? "Плашка показывает итоговый счёт" : "Плашка показывает превью";
    const o = sc.result.override;
    $("#scResState").textContent = "Сейчас в плашке: " + ((o === "final" || (o === "auto" && fin)) ? "Итоговый счёт " + D.teams.home.score + ":" + D.teams.away.score : "Превью матча");
    const t = sc.timer, left = Math.ceil(X.timerLeftMs() / 1000);
    $("#scTNow").textContent = (t.until ? (left > 0 ? "идёт отсчёт" : "время вышло") : t.pausedMs > 0 ? "на паузе" : "остановлен") + " · " + String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0");
  };
})();
