/* Живые группы и сетка по формулам источников матчей расписания. */
const divisionKey = (x) => JSON.stringify([x.competition || x.court || '', x.gender || '']);
const genderName = (g) => ({'М':'Мужчины','Ж':'Женщины'})[g] || g || 'Без категории';

function renderPools() {
  const panel = $('#autoBracket'), groups = T.groups || [], playoff = (T.schedule || []).filter(m => m.sourceA || m.sourceB);
  const byCategory = new Map([...groups, ...playoff].map(x => [divisionKey(x), x]));
  panel.hidden = byCategory.size === 0;
  if (panel.hidden) return false;
  const cat = $('#gridCategory'), selected = cat.value;
  const options = [...byCategory].sort((a,b)=>(a[1].gender!=='М')-(b[1].gender!=='М') || a[1].gender.localeCompare(b[1].gender, 'ru')).map(([id,x]) => {
    const duplicate = [...byCategory.values()].filter(o=>o.gender===x.gender).length > 1;
    const label = genderName(x.gender) + (duplicate ? ' · '+(x.court || x.courts?.join('/') || x.competition) : '');
    return `<option value="${esc(id)}">${esc(label)}</option>`;
  }).join('');
  if (cat.dataset.options !== options) {
    cat.innerHTML = options; cat.dataset.options = options;
    if (byCategory.has(selected)) cat.value = selected;
    else cat.value = [...byCategory].find(([,x])=>x.gender==='М')?.[0] || cat.options[0].value;
  }
  const division = (x) => divisionKey(x) === cat.value;
  const cards = groups.filter(division).map(g => `<section class="card pool"><h3>Группа ${esc(g.name)} <span class="small muted">${g.finished}/${g.total}${g.complete ? ' · завершена' : ''}</span></h3>` +
    `<table><thead><tr><th>№</th><th>Команда</th><th>И</th><th>В</th><th>П</th><th>Заб</th><th>Проп</th><th>+/−</th></tr></thead><tbody>${g.rows.map(r => `<tr class="${r.rank<=2 ? 'qualifies' : ''}"><td>${r.rank}</td><td>${esc(teamById(r.teamId)?.name || '')}</td><td>${r.played}</td><td>${r.wins}</td><td>${r.losses}</td><td>${r.pointsFor}</td><td>${r.pointsAgainst}</td><td>${r.diff>0 ? '+' : ''}${r.diff}</td></tr>`).join('')}</tbody></table></section>`).join('');
  updatePoolHTML($('#poolTables'), cards);
  const grid = playoff.filter(division).sort(sortSlots);
  const third = grid.find(m=>m.sourceA?.result==='loser' && m.sourceB?.result==='loser');
  const primary = grid.filter(m=>m!==third);
  // Глубина определяется зависимостями, а не временем или текстом редактируемого заголовка.
  const byId = new Map(primary.map(m=>[m.id,m]));
  const rounds = new Map();
  function depth(m) {
    if (!rounds.has(m.id)) {
      rounds.set(m.id, 0);
      rounds.set(m.id, Math.max(0, ...[m.sourceA,m.sourceB].filter(s=>byId.has(s?.match)).map(s=>1+depth(byId.get(s.match)))));
    }
    return rounds.get(m.id);
  }
  const columns = [];
  for (const m of primary) (columns[depth(m)] ||= []).push(m);
  const tree = columns.map((col,i) => {
    const title = i===columns.length-1 ? 'Финал' : i===columns.length-2 ? 'Полуфиналы' : 'Четвертьфиналы';
    return `<div class="round"><h4>${title}</h4><div class="col">${col.map((m,j)=>`<div class="mw ${j%2?'bot':'top'}">${poolMatch(m)}${i<columns.length-1?'<i class="st"></i><i class="vl"></i>':''}${i?'<i class="in"></i>':''}</div>`).join('')}</div></div>`;
  }).join('');
  updatePoolHTML($('#autoTree'), tree ? `<div class="tree">${tree}</div>` : '');
  updatePoolHTML($('#autoThird'), third ? `<h4>Матч за 3 место</h4>${poolMatch(third)}` : '');
  return true;
}
function updatePoolHTML(el, html) {
  if (el.dataset.rendered !== html) { el.innerHTML = html; el.dataset.rendered = html; }
}
function poolMatch(m) {
  const live = T.activeMatchId === m.id, final = m.status === 'finished';
  const score = live ? liveScore(m) : final ? {A:m.scoreA,B:m.scoreB} : null;
  const row = (side) => {
    const id = m['team'+side+'Id'], tm = teamById(id), hint = m['source'+side] && m['hint'+side] && !m['override'+side] ? m['hint'+side] : '';
    return `<div class="tr${final && m.winnerId===id ? ' win' : ''}${!id ? ' tbd' : ''}" style="--c:${esc(tm?.color || '#555')}"><span class="nm" title="${esc(slotName(m,side))}">${tm && hint ? `<small class="muted">${esc(hint)} · </small>` : ''}${esc(slotName(m,side))}</span><b class="sc">${esc(score?.[side] ?? '')}</b></div>`;
  };
  const status = live ? 'Идёт сейчас' : final ? 'Сыгран' : m.teamAId && m.teamBId ? 'Готов' : 'Ждёт участников';
  const id = esc(m.id), edit = final || (!live && m.teamAId && m.teamBId) ? `<button data-edit="${id}">${final?'Править счёт':'Счёт'}</button>` : '';
  return `<article class="mc${live?' live':''}" data-playoff="${id}"><div class="lb"><span>${esc(m.time)} · ${esc(m.label)}</span><span class="${live?'live':final?'fin':''}">${status}</span></div>${row('A')}${row('B')}${DISPLAY ? '' : `<div class="ctl">${entryButtons(m)}${edit}</div>`}</article>`;
}
$('#gridCategory').onchange = () => { if (T) renderPools(); };
