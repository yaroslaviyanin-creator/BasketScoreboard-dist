/* Справочник команд турнира и настройки ручного посева. */
let seeds = [], selectedTeam = '', editor = null;
const PALETTE = ['#d6262f','#1f5fd6','#16a34a','#f59e0b','#7c3aed','#0891b2','#db2777','#4b5563'];
const teamChanges = new Map();

function allTeams() {
  const ts = new Map((T?.teams || []).map(t=>[t.id,t]));
  for (const [id,d] of teamChanges) ts.set(id,{...ts.get(id),...d.shadow,id});
  return [...ts.values()];
}
function teamSaveStatus() {
  const d=teamChanges.get(selectedTeam), el=$('#teamSaveState');
  el.textContent=d?.error ? 'Не сохранено' : d?.sending || d && Object.keys(d.delta).length ? 'Сохраняю…' : 'Сохранено';
  el.dataset.error=String(!!d?.error);
}
function queueTeam(id, changes, create=false) {
  const d=teamChanges.get(id) || {delta:{},shadow:{},create,version:0};
  Object.assign(d.delta,changes);Object.assign(d.shadow,changes);d.error=false;
  teamChanges.set(id,d);clearTimeout(d.timer);
  d.timer=setTimeout(()=>flushTeam(id).catch(()=>{}),280);
  renderTeamList();teamSaveStatus();
}
async function flushTeam(id) {
  const d=teamChanges.get(id);if(!d)return;
  if(d.sending) { await d.sending;return flushTeam(id); }
  clearTimeout(d.timer);
  const patch=d.delta;
  if(!Object.keys(patch).length)return;
  d.delta={};d.error=false;
  d.sending=BS.act('tournamentTeamSave',{teamId:id,patch,create:d.create});
  teamSaveStatus();
  try {const res=await d.sending;d.create=false;d.version=res.version;}
  catch(e) { d.delta={...patch,...d.delta};d.error=true;throw e; }
  finally {d.sending=null;teamSaveStatus();}
  if(Object.keys(d.delta).length) return flushTeam(id);
}
function flushTeamEdits() { return Promise.all([...teamChanges.keys()].map(flushTeam)); }
window.addEventListener('pagehide',()=>{
  // Небольшие отложенные изменения отправляем и при уходе со страницы.
  for(const [id,d] of teamChanges) {
    if(d.sending || d.error || !Object.keys(d.delta).length)continue;
    const data=new Blob([JSON.stringify({type:'tournamentTeamSave',teamId:id,patch:d.delta,create:d.create})],{type:'application/json'});
    if(data.size<60000)navigator.sendBeacon('/api/action',data);
  }
});
function modeFor(t) {
  return t.rosterMode || ((T.schedule || []).some(m=>m.mode==='3x3' && [m.teamAId,m.teamBId].includes(t.id)) ? '3x3' : S.match.mode);
}
function renderTeamList() {
  const q=$('#teamSearch').value.toLocaleLowerCase('ru').trim();
  const out=allTeams().filter(t=>[t.name,t.short].some(n=>(n || '').toLocaleLowerCase('ru').includes(q))).map(t=>{
    const n=(t.players || []).length, photos=(t.players || []).some(p=>p.photo);
    return `<button class="team-pick" data-team-id="${esc(t.id)}" type="button" aria-pressed="${selectedTeam===t.id}"><span class="mini-team" style="--mini:${TeamEditor.colors(t.color)}">${t.logo?`<img src="${esc(t.logo)}" alt="">`:''}</span><span class="team-name" title="${esc(t.name)}">${esc(t.name)}</span><span class="small ${n>=3?'count-ready':'muted'}">${n} игр. <span class="asset-icons" title="${t.logo?'Есть логотип. ':''}${photos?'Есть фотографии игроков':''}">${t.logo?'◈':''}${photos?' 📷':''}</span></span></button>`;
  }).join('') || '<p class="small muted">Команды не найдены.</p>';
  const el=$('#teamList');if(el.dataset.html!==out){el.innerHTML=out;el.dataset.html=out;}
}
function selectTeam(id, focus=false) {
  selectedTeam=id;
  const box=$('#teamDetail');box.replaceChildren();editor=null;
  const t=allTeams().find(t=>t.id===id);
  if(t) {
    const root=document.createElement('section');root.className='card';root.id='tournamentTeamEditor';box.append(root);
    editor=new TeamEditor.Editor(root,{modePicker:true,save:delta=>queueTeam(id,delta)});
    editor.sync(t,modeFor(t),true);
    if(focus){const name=root.querySelector('[data-tf=name]');name.focus();name.select();}
  } else box.textContent='Выберите или добавьте команду.';
  renderTeamList();teamControls();
}
function teamControls() {
  $('#teamToolbar').hidden=!editor;
  $('#applyTeam').hidden=!selectedTeam || !T?.activeMatchId || !Object.values(T.activeSides || {}).includes(selectedTeam);
  teamSaveStatus();
}
function renderTeamsPane() {
  if(DISPLAY || !T)return;
  for(const [id,d] of teamChanges) if(!d.sending && !Object.keys(d.delta).length && d.version && S.version>=d.version)teamChanges.delete(id);
  if(tab!=='teams')return;
  const ts=allTeams();
  if(!editor || !ts.some(t=>t.id===selectedTeam))selectTeam(ts[0]?.id || '');
  else {
    const t=ts.find(t=>t.id===selectedTeam);
    if(!editor.root.contains(document.activeElement))editor.sync(t,modeFor(t));
    renderTeamList();teamControls();
  }
  renderSeeds(ts);
}
function renderSeeds(teams) {
  if(document.activeElement===$('#tTitle'))return;
  $('#tTitle').value=T.title || '';
  $('#tSize').value=String(T.size);$('#tThird').checked=!!T.hasThirdPlace;
  const n=T.size;
  if(seeds.length!==n) {
    const r1=T.matches.filter(m=>m.round===1).sort((a,b)=>a.index-b.index);
    seeds=Array.from({length:n},(_,i)=>r1[i>>1]?.[i%2?'teamBId':'teamAId'] || '');
  }
  const ids=new Set(teams.map(t=>t.id));seeds=seeds.map(id=>ids.has(id)?id:'');
  const opts=(sel)=>'<option value="">—</option>'+teams.map(t=>`<option value="${esc(t.id)}" ${t.id===sel?'selected':''}>${esc(t.name)}</option>`).join('');
  const html=Array.from({length:n/2},(_,i)=>`<div class="seedrow"><span class="muted small">Пара ${i+1}</span><select data-seed="${2*i}">${opts(seeds[2*i])}</select><select data-seed="${2*i+1}">${opts(seeds[2*i+1])}</select></div>`).join('');
  const el=$('#seeds');if(el.dataset.html!==html && !el.contains(document.activeElement)){el.innerHTML=html;el.dataset.html=html;}
}
$('#seeds').onchange=(e)=>{if(e.target.dataset.seed!=null)seeds[+e.target.dataset.seed]=e.target.value;};
$('#teamSearch').oninput=renderTeamList;
$('#teamList').onclick=(e)=>{const b=e.target.closest('[data-team-id]');if(b && b.dataset.teamId!==selectedTeam)selectTeam(b.dataset.teamId);};
$('#addTeam').onclick=()=>{
  const n=allTeams().length+1,id=BS.uid();$('#teamSearch').value='';
  queueTeam(id,{name:`Команда ${n}`,short:`К${n}`,color:PALETTE[(n-1)%PALETTE.length],numColor:'#ffffff',city:'',coach:'',logo:'',players:[]},true);
  selectTeam(id,true);flushTeam(id).catch(()=>{});
};
$('#deleteTeam').onclick=async()=>{
  const t=allTeams().find(x=>x.id===selectedTeam);if(!t || !confirm(`Удалить команду «${t.name}»?`))return;
  try {await flushTeam(t.id); await BS.act('tournamentTeamDelete',{teamId:t.id});teamChanges.delete(t.id);}catch(_){}
};
$('#applyTeam').onclick=async()=>{
  const id=selectedTeam, matchId=T.activeMatchId, button=$('#applyTeam');button.disabled=true;
  try {await flushTeam(id);const r=await BS.act('tournamentTeamApply',{teamId:id,matchId});BS.toast(r.kept?`Применено. Для сохранения статистики оставлено игроков: ${r.kept}`:'Команда обновлена. Счёт и время сохранены.');}
  catch(_) {} finally {button.disabled=false;}
};
$('#tTitle').onchange=(e)=>BS.patch('tournament',{title:e.target.value});
$('#tSize').onchange=(e)=>{seeds=[];BS.patch('tournament',{size:+e.target.value});};
$('#tThird').onchange=(e)=>BS.patch('tournament',{hasThirdPlace:e.target.checked});
$('#draw').onclick=()=>{
  const ids=allTeams().map(t=>t.id);
  for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  seeds=Array.from({length:T.size},(_,i)=>ids[i] || '');renderTeamsPane();BS.toast('Жеребьёвка проведена — нажмите «Построить сетку»');
};
$('#build').onclick=async()=>{
  const used=seeds.filter(Boolean);
  if(new Set(used).size!==used.length)return BS.toast('Одна команда стоит в сетке дважды');
  if(used.length<2)return BS.toast('Для сетки нужно хотя бы две команды');
  if(T.matches.some(m=>m.status!=='pending') && !confirm('В сетке есть сыгранные или идущие матчи. Сбросить результаты ручной сетки?'))return;
  try {await flushTeamEdits();await BS.act('tournamentBuild',{size:T.size,hasThirdPlace:$('#tThird').checked,seeds});tab='bracket';render();}catch(_){}
};
