/* Пульт плашек (часть 2): редакторы под кнопками эфира. */
(() => {
  const X = window.SCD, { inp, sel, tbl } = X;
  const rowsHtml = [0, 1, 2, 3].map((i) => `<div class="srow">
    <input data-p="schedule.rows.${i}.gender" placeholder="Ж/М" maxlength="2" style="width:44px">
    <input data-p="schedule.rows.${i}.a" placeholder="Команда 1">
    <input data-p="schedule.rows.${i}.b" placeholder="Команда 2">
    <input data-p="schedule.rows.${i}.time" placeholder="17:30" style="width:70px">
    <input data-p="schedule.rows.${i}.score" placeholder="20:21" style="width:70px">
    <label class="chk"><input data-p="schedule.rows.${i}.done" type="checkbox"> сыгран</label></div>`).join("");
  const groupsHtml = [0, 1, 2, 3].map((g) => `<div class="gbox"><label class="sf"><span>Группа ${g + 1}: буква (пусто — не показывать)</span><input data-p="groups.list.${g}.name" placeholder="A"></label>${tbl(`groups.list.${g}.rows`, 5)}</div>`).join("");
  X.root.innerHTML = `
    <details open><summary>Расписание игр / Результаты</summary><div class="grp">
      ${sel("Режим", "schedule.mode", [["auto", "Авто (есть сыгранные → 2+2)"], ["schedule", "Только расписание"], ["both", "2 сыгранных + 2 предстоящих"]])}
      ${sel("Данные", "schedule.source", [["bracket", "Из сетки (авто)"], ["schedule", "Из расписания турнира (авто)"], ["manual", "Вручную (строки ниже)"]])}
      ${inp("Заголовок", "schedule.title")}${inp("Год", "schedule.year")}${inp("Город", "schedule.city")}${inp("Стадия (вертикально)", "schedule.stage")}
      <div class="rows">${rowsHtml}</div>
      <div class="row"><button id="scPull">Подтянуть из сетки</button><span class="small muted">Копирует сыгранные и ближайшие матчи в строки. Уже вписанные время и Ж/М не затираются.</span></div></div></details>
    <details><summary>Превью матча → Итоговый счёт</summary><div class="grp">
      ${sel("Состояние", "result.override", [["auto", "Авто по статусу матча"], ["preview", "Превью матча"], ["final", "Итоговый счёт"]])}
      ${inp("Заголовок до игры", "result.previewTitle")}${inp("Заголовок после игры", "result.finalTitle")}
      ${inp("Стадия", "result.stage")}${inp("Ж / М", "result.gender")}${inp("Город команды 1", "result.cityHome")}${inp("Город команды 2", "result.cityAway")}
      <div class="small muted" id="scResState"></div></div></details>
    <details><summary>Судьи, комментаторы, персона</summary><div class="grp">
      ${inp("Плашка: верхняя вкладка", "persona.head")}${inp("Имя", "persona.name")}${inp("Номер (необязательно)", "persona.num")}
      ${inp("Нижняя строка слева", "persona.role")}${inp("Посередине", "persona.mid")}${inp("Справа", "persona.right")}
      <label class="sf wide"><span>Судьи: по одному в строке, «Имя Фамилия | город или должность». «Судейская бригада» (Курчатов Баскет) берёт первые две строки</span><textarea data-list="referees" rows="3"></textarea></label>
      <div id="scRefBtns" class="row"></div>
      <label class="sf wide"><span>Комментаторы: «Имя Фамилия | должность»</span><textarea data-list="commentators" rows="3"></textarea></label>
      <div id="scComBtns" class="row"></div></div></details>
    <details><summary>Группы (Суперкубок)</summary><div class="grp">${inp("Слово в заголовке таблицы", "groups.title")}<div class="row"><label>Категория <select id="scPoolSource"></select></label><button id="scPullPools">Подтянуть таблицы из расписания</button></div><div class="rows gboxes">${groupsHtml}</div></div></details>
    <details><summary>Итоговое положение (Суперкубок)</summary><div class="grp">${inp("Заголовок", "standings.title")}${inp("Этап", "standings.stage")}
      <div class="gbox"><div class="small muted">Левая таблица (места 1–8)</div>${tbl("standings.left", 8)}</div>
      <div class="gbox"><div class="small muted">Правая таблица (места 9–16)</div>${tbl("standings.right", 8)}</div></div></details>`;
})();
