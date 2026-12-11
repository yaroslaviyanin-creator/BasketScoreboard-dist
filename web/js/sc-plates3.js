/* Плашки Суперкубка: «Группы» (п. 5 макета) и «Итоговое положение» (п. 6). Данные вводятся в пульте (STATE.graphics.sc.groups / standings). */
(function () {
  const SC = window.SC, esc = BS.esc, up = SC.up;
  const val = (r) => (r && r.val != null ? r.val : "");

  // ---- 5. Группы: до четырёх таблиц 2×2; заголовок (ГРУППА + буква) → из-под него вниз выдвигаются строки
  function groups(st, S) {
    const g = S.groups, A = SC.anim(1);
    const list = (g.list || []).filter((x) => x.name || (x.rows || []).some((r) => r.team)).slice(0, 4);
    const card = (x) => {
      const data = (x.rows || []).some(r=>r.stats);
      const rows = data ? x.rows.filter(r=>r.team || r.stats) : (x.rows || []).slice(0,4);
      const fields = r => { const s = r.stats || {}; return [s.played, val(r), s.losses, s.pointsFor, s.pointsAgainst, s.diff>0 ? '+'+s.diff : s.diff]; };
      const columns = a => a.map(n=>`<i>${esc(n)}</i>`).join('');
      return `<div class="gc${data ? ' data' : ''}" style="--row-h:${Math.min(72, Math.floor(570 / Math.max(1,rows.length)))}px"><div class="gh" ${A("wr", 0)}><span class="h">${esc(up(g.title))}</span><b class="n">${esc(up(x.name))}</b></div>` +
        `<div class="gr">${data ? `<div class="gl keys" ${A('wd',1)}><small>№</small><span class="r">Команда</span>${columns(['И','В','П','З','Пр','+/−'])}</div>` : ''}${rows.map((r, i) => `<div class="gl ${i % 2 ? 'e' : ''}" ${A('wd',1,i,rows.length)}>${data ? `<small>${esc(r.stats?.rank || i+1)}</small>` : ''}<span class="r fit">${esc(r.team)}</span>${data ? columns(fields(r)) : `<b class="n">${esc(val(r))}</b>`}</div>`).join('')}</div></div>`;
    };
    return `<div class="gg">${list.map(card).join("")}</div>`;
  }

  // ---- 6. Итоговое положение: левая таблица (1–8) и правая (9–16) выезжают навстречу, затем вверх — заголовки
  function standings(st, S) {
    const o = S.standings, A = SC.anim(1);
    const table = (rows, from, dir) => {
      const lines = (rows || []).slice(0, 8);
      return `<div class="sw"><div class="sh" ${A("wu", 1)}><span class="h">${esc(up(o.title))}</span><b class="h fit">${esc(up(o.stage))}</b></div>` +
        `<div class="sb" ${A(dir, 0)}>${lines.map((r, i) => `<div class="sl ${i % 2 ? "e" : ""}"><i class="n">${from + i}</i><span class="r fit">${esc(r.team)}</span><b class="n">${esc(val(r))}</b></div>`).join("")}</div></div>`;
    };
    return `<div class="ss">${table(o.left, 1, "el")}${table(o.right, 9, "er")}</div>`;
  }

  SC.simple2 = {groups, standings};
})();
