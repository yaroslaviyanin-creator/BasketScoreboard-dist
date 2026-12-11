/* Список по дням. Редактор привязывает команды к общему справочнику. */
const SLOT_EDITIONS = { kurchatov: 'Курчатов Баскет', supercup: 'Суперкубок' };
const slotName = (m, side) => teamById(m['team' + side + 'Id'])?.name || m['hint' + side] || 'Команда ' + (side === 'A' ? 1 : 2);
const slotDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('ru-RU', {day:'numeric', month:'long', weekday:'long'});
const sortSlots = (a,b) => (a.date+a.time).localeCompare(b.date+b.time);
let slotEdit = null, pickedCourt = '', pendingCourt = '';
try { pickedCourt = localStorage.getItem('basket.schedule.court') || ''; } catch (_) {}
const courts = () => [...new Set(['Корт 1', 'Корт 2', 'Детский', ...(T.schedule || []).map(m => m.court).filter(Boolean)])];

function slotPair(m, score, withHints = true) {
  return ['A','B'].map(side => {
    const tid = m['team'+side+'Id'], hint = m['source'+side] && m['hint'+side];
    const winner = m.status === 'finished' && tid === m.winnerId;
    const name = slotName(m,side);
    return `<span class="${winner ? 'won' : ''}">${esc(name)}${score ? ` <b class="scoreline">${esc(score[side])}</b>` : ''}${withHints && tid && hint && !m['override'+side] ? `<small class="source muted">${esc(hint)} · ${esc(name)}</small>` : ''}</span>`;
  });
}

function renderSchedule() {
  if (!T || DISPLAY) return;
  const all = [...(T.schedule || [])].sort(sortSlots);
  const tabs = ['', ...courts()];
  if (pendingCourt && tabs.includes(pendingCourt)) {   // после сохранения слота переходим на его корт
    pickedCourt = pendingCourt; pendingCourt = '';
    try { localStorage.setItem('basket.schedule.court', pickedCourt); } catch (_) {}
  }
  if (!tabs.includes(pickedCourt)) pickedCourt = '';
  const htmlTabs = tabs.map(c => `<button type="button" data-court="${esc(c)}" aria-pressed="${c === pickedCourt}">${esc(c || 'Все')}</button>`).join('');
  const bar = $('#courtTabs');
  if (bar.dataset.tabs !== htmlTabs) { bar.innerHTML = htmlTabs; bar.dataset.tabs = htmlTabs; }
  const rows = pickedCourt ? all.filter(m => m.court === pickedCourt) : all;
  const day = $('#slotDay'), picked = day.value;
  const dates = [...new Set(['2026-12-12','2026-12-13', ...rows.map(m=>m.date)])].sort();
  const opts = '<option value="">Все</option>' + dates.map(d => `<option value="${esc(d)}">${esc(d === '2026-12-12' ? '12 дек' : d === '2026-12-13' ? '13 дек' : slotDate(d))}</option>`).join('');
  if (day.dataset.options !== opts) { day.innerHTML = opts; day.dataset.options = opts; day.value = dates.includes(picked) ? picked : ''; }
  const keywords = $('#slotSearch').value.toLocaleLowerCase('ru').trim().split(/\s+/).filter(Boolean);
  const visible = rows.filter(m => {
    const text = [m.time,m.label,m.gender,m.court,m.date,m.kind === 'ceremony' ? '' : slotName(m,'A')+' '+slotName(m,'B'),SLOT_EDITIONS[m.edition],m.edition].join(' ').toLocaleLowerCase('ru');
    return (!day.value || m.date === day.value) && keywords.every(q=>text.includes(q));
  });
  $('#slotCount').textContent = `${visible.length} / ${rows.length}`;
  let prev = '', html = '';
  for (const m of visible) {
    if (m.date !== prev) { html += `<h3>${esc(slotDate(m.date))}</h3>`; prev = m.date; }
    const id = esc(m.id), live = m.id === T.activeMatchId, finished = m.status === 'finished';
    const both = teamById(m.teamAId) && teamById(m.teamBId), ls = live ? liveScore(m) : null;
    const score = ls || (finished ? {A:m.scoreA,B:m.scoreB} : null);
    const pair = slotPair(m, score);
    const ceremony = m.kind === 'ceremony';
    html += `<div class="slot${live ? ' live' : ''}" data-slot="${id}"><div><b>${esc(m.time)}</b> ${esc(m.court)}<br><span class="muted small">${esc([m.label,m.gender].filter(Boolean).join(' · '))}</span></div>` +
      `<strong>${ceremony ? 'Открытие / пауза' : `<span class="pair">${pair[0]} <span class="muted">—</span> ${pair[1]}</span>`}</strong>` +
      `<span class="small muted">${ceremony ? 'Событие без игры' : `${esc(SLOT_EDITIONS[m.edition])} · 3×3${live ? ' · Идёт сейчас' : finished ? ' · Сыгран' : !both ? ' · Ждёт участников' : ''}`}</span><div class="row">` +
      (!live && !finished ? `<button data-slot-edit="${id}">Править</button>` : '') +
      (both && !ceremony && !live ? `<button data-edit="${id}" title="${finished ? 'Исправить итоговый счёт' : 'Ввести результат вручную'}">${finished ? 'Править счёт' : 'Счёт'}</button>` : '') +
      (!ceremony && both ? entryButtons(m) : '') + protoButton(m) + '</div></div>';
  }
  const list = $('#slotList');
  html ||= '<p class="muted">Нет подходящих слотов.</p>';
  if (list.dataset.rows !== html) { list.innerHTML = html; list.dataset.rows = html; }
}

function editSlot(m) {
  if (!T) return;
  slotEdit = m || null;
  const form = $('#slotForm');
  form.reset();
  const picked = side => m?.['source'+side] && !m?.['override'+side] ? '' : m?.['team'+side+'Id'] || '';
  const vals = {date:m?.date || $('#slotDay').value || '2026-12-12', time:m?.time || '', label:m?.label || '', gender:m?.gender || '', edition:m?.edition || 'kurchatov', court:m?.court || pickedCourt || 'Корт 2', aId:picked('A'), bId:picked('B')};
  for (const [k,v] of Object.entries(vals)) form.elements.namedItem(k).value = v;
  form.elements.ceremony.checked = m?.kind === 'ceremony';
  for (const side of ['A','B']) {
    const sel = $('#slot'+side);
    const auto = m?.['source'+side] ? `— Авто по сетке: ${slotName(m,side)} —` : '— Не выбрана / авто по сетке —';
    sel.innerHTML = `<option value="">${esc(auto)}</option>` + T.teams.map(t => {
      const n = (t.players || []).length;
      return `<option value="${esc(t.id)}">${esc(t.name)} (${n ? n + ' игр.' : 'нет состава'})</option>`;
    }).join('');
    sel.value = vals[side.toLowerCase() + 'Id'] || '';
  }
  fillCourt(vals.court);
  $('#slotTitle').textContent = m ? 'Править слот расписания' : 'Новый матч / слот';
  syncSlotKind();
  $('#slotDlg').showModal();
}
const OTHER_COURT = '__other';
function fillCourt(value) {
  const sel = $('#slotCourtSel'), list = courts();
  if (value && !list.includes(value)) list.push(value);
  sel.innerHTML = list.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') + `<option value="${OTHER_COURT}">Другой корт…</option>`;
  sel.value = value || list[0];
  $('#slotCourt').value = '';
  syncCourtField();
}
function syncCourtField() {
  const other = $('#slotCourtSel').value === OTHER_COURT, input = $('#slotCourt');
  input.hidden = !other;
  input.required = other;
  if (other) input.focus();
}
$('#slotCourtSel').onchange = syncCourtField;
function syncSlotKind() { $('#slotA').disabled = $('#slotB').disabled = $('#slotSwap').disabled = $('#slotCeremony').checked; }
$('#slotSwap').onclick = () => { const a = $('#slotA'), b = $('#slotB'), v = a.value; a.value = b.value; b.value = v; };
$('#slotCeremony').onchange = syncSlotKind;
$('#courtTabs').onclick = (e) => {
  const b = e.target.closest('[data-court]');
  if (!b) return;
  pickedCourt = b.dataset.court;
  try { localStorage.setItem('basket.schedule.court', pickedCourt); } catch (_) {}
  renderSchedule();
};
$('#slotDay').onchange = renderSchedule;
$('#slotSearch').oninput = renderSchedule;
$('#kbPreset').onclick = () => BS.act('tournamentSchedulePreset').catch(() => {});
$('#slotAdd').onclick = () => editSlot();
$('#slotCancel').onclick = () => $('#slotDlg').close();
$('#slotList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-slot-edit]');
  if (b) editSlot(T.schedule.find(m=>m.id===b.dataset.slotEdit));
});
$('#slotForm').onsubmit = (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.currentTarget));
  const selCourt = $('#slotCourtSel').value;
  values.court = selCourt === OTHER_COURT ? $('#slotCourt').value.trim() : selCourt;
  if (!values.court) { $('#slotCourt').focus(); return; }
  const m = slotEdit;
  BS.act('tournamentScheduleSave', { ...values, ceremony:$('#slotCeremony').checked, matchId:m?.id, hintA:m?.hintA, hintB:m?.hintB })
    .then(() => {
      if (pickedCourt && pickedCourt !== values.court) { pendingCourt = values.court; renderSchedule(); }   // матч должен сразу быть виден
      $('#slotDlg').close();
    }).catch(() => {});
};
