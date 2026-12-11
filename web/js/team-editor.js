/* Общий редактор логотипов, карточки команды и составов. Хранилище задают страницы. */
(() => {
  const esc = BS.esc, copy = (x) => JSON.parse(JSON.stringify(x));
  const PHOTO = 'Фото игрока', LOGO = 'Логотип команды';
  const colors = (value, fallback = '#d6262f') => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
  const names = (text) => { const [first = '', ...last] = text.trim().split(/\s+/); return {first,last:last.join(' ')}; };
  let dialog;
  function pickFile(accept) {
    const el = document.createElement('input');
    el.type='file'; el.accept=accept;
    el.onchange=() => el.files[0] && el.onpick(el.files[0]);
    const chosen = new Promise(resolve => { el.onpick=resolve; el.oncancel=()=>resolve(null); });
    el.click(); return chosen;
  }
  const parseFile = async (f) => BS.post('/api/roster/parse',{name:f.name,data:await BS.fileToDataURL(f)});
  function parseText(text) {
    const lines = text.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const tokens = lines.map(x=>!x.includes(';') && !x.includes(',') && x.split('\t').length<=2 && x.match(/^(\d{1,3})[ \t]+(\S[\s\S]*)$/));
    if (tokens.length && tokens.every(Boolean)) return Promise.resolve({players:tokens.map(([,num, full]) => ({num,...names(full)})), coach:''});
    return BS.post('/api/roster/parse',{text});
  }
  function importDialog(editor, initial) {
    if (!dialog) { dialog=document.createElement('dialog'); dialog.className='roster-import'; document.body.append(dialog); }
    let parsed=null, revision=0;
    dialog.innerHTML = `<h2>Импорт состава</h2>${initial ? '' : '<label for="rosterPaste">Строки игроков</label><textarea id="rosterPaste" placeholder="07\tИван Петров\n12\tАнна Смирнова\nМожно вставить таблицу с заголовками"></textarea>'}<div class="row"><button data-import="preview" ${initial ? 'hidden' : ''}>Предпросмотр</button><span class="muted small" data-import-status role="status"></span></div><div class="preview" data-import-preview></div><div class="row"><button class="primary" data-import="append" disabled>Добавить</button><button data-import="replace" disabled>Заменить состав</button><button data-import="cancel">Отмена</button></div>`;
    const txt=dialog.querySelector('textarea');
    const $=(key)=>dialog.querySelector(`[data-import=${key}]`);
    function show(data, msg='') {
      parsed=data;
      const players=parsed?.players || [];
      $('append').disabled=$('replace').disabled=!players.length;
      dialog.querySelector('[data-import-status]').textContent=msg || (parsed ? `Игроков: ${players.length}` : '');
      dialog.querySelector('[data-import-preview]').innerHTML=players.length ? `<table class="grid"><thead><tr><th>№</th><th>Фамилия</th><th>Имя</th></tr></thead><tbody>${players.map(p=>`<tr><td>${esc(p.num)}</td><td>${esc(p.last)}</td><td>${esc(p.first)}</td></tr>`).join('')}</tbody></table>` : '';
    }
    if (txt) txt.oninput=()=>{ revision++; show(null); };
    $('preview').onclick=async ()=>{
      if (!txt.value.trim()) return show(null,'Вставьте строки игроков');
      const at=++revision;
      try { const data=await parseText(txt.value); if (at===revision) show(data); }
      catch(e) { if(at===revision)show(null,'Ошибка: '+e.message); }
    };
    const apply=(replace)=>{ if(parsed) { editor.applyImport(parsed,replace); dialog.close(); } };
    $('append').onclick=()=>apply(false);
    $('replace').onclick=()=>apply(true);
    $('cancel').onclick=()=>dialog.close();
    dialog.showModal();
    if (initial) show(initial); else txt.focus();
  }

  class Editor {
    constructor(root, opts) {
      this.root=root; this.opts=opts; this.model={}; this.mode='3x3'; this.colorKey=opts.colorKey || 'numColor';
      root.classList.add('team-editor');
      root.addEventListener('input',e=>this.input(e)); root.addEventListener('change',e=>this.input(e));
      root.addEventListener('click',e=>this.click(e));
      root.addEventListener('keydown',e=>{ if(e.key==='Enter' && e.target.matches('[data-quick]')) {e.preventDefault();this.quickAdd();} });
      root.addEventListener('dragover',e=>{const el=e.target.closest('[data-media]');if(el){e.preventDefault();el.classList.add('drag-target');}});
      root.addEventListener('dragleave',e=>e.target.closest('[data-media]')?.classList.remove('drag-target'));
      root.addEventListener('drop',e=>{const el=e.target.closest('[data-media]');if(!el)return;e.preventDefault();el.classList.remove('drag-target');const f=e.dataTransfer.files[0];if(f)this.upload(el,f);});
    }
    sync(data, mode, force=false) {
      const model=copy({...data,players:data.players || []});
      if (!force && this.mode===mode && JSON.stringify(this.model)===JSON.stringify(model)) return;
      this.model=model; this.mode=mode; this.render();
    }
    limit() { return this.mode==='5x5' ? 5 : 3; }
    get players() { return this.model.players; }
    push(delta) {
      Object.assign(this.model,copy(delta));
      this.opts.save(copy(delta));
    }
    field(k,label,attrs='') {
      return `<label for="${this.root.id}-${k}">${label}</label><input id="${this.root.id}-${k}" data-tf="${k}" value="${esc(this.model[k])}" ${attrs}>`;
    }
    asset(kind,url,playerId='') {
      const title=kind==='logo'?LOGO:PHOTO;
      return `<button type="button" class="asset-button" data-media="${kind}" ${playerId ? `data-player="${esc(playerId)}"` : ''} title="${title}: загрузить или перетащить файл" aria-label="${title}: загрузить">${url?`<img alt="" src="${esc(url)}">`:kind==='logo'?'Логотип':'+'}</button>${url ? `<button type="button" class="asset-x" data-remove-media="${kind}" ${playerId ? `data-player="${esc(playerId)}"` : ''} title="Убрать ${kind==='logo'?'логотип':'фото'}" aria-label="Убрать ${kind==='logo'?'логотип':'фото'}">×</button>` : ''}`;
    }
    render() {
      const mode5=this.mode==='5x5';
      this.root.style.setProperty('--team-color',colors(this.model.color));
      this.root.innerHTML=`${this.opts.title ? `<h2>${esc(this.opts.title)}</h2>`:''}<div class="team-head"><div class="media-col" data-logo-box>${this.asset('logo',this.model.logo)}<button type="button" data-action="logo">Загрузить</button></div><div class="team-fields">
      ${this.field('name','Название','maxlength="160"')} ${this.field('short','Коротко (на табло)','maxlength="12"')} ${this.field('city','Город','maxlength="160"')} ${this.field('coach','Главный тренер','maxlength="160"')}
      <label for="${this.root.id}-color">Цвета</label><div class="row"><input type="color" id="${this.root.id}-color" data-tf="color" aria-label="Основной цвет" value="${colors(this.model.color)}"><input type="color" data-tf="${this.colorKey}" aria-label="Цвет номера" value="${colors(this.model[this.colorKey],'#ffffff')}"><span class="muted small">основной / цвет номера</span></div>
      ${this.opts.modePicker ? `<label for="${this.root.id}-mode">Формат состава</label><select id="${this.root.id}-mode" data-format><option value="3x3" ${mode5?'':'selected'}>3 × 3</option><option value="5x5" ${mode5?'selected':''}>5 × 5</option></select>` : ''}</div></div>
      <h3 class="roster-title">Состав <span data-roster-count></span></h3>
      <div class="roster-scroll"><table class="grid roster" aria-label="Состав команды"><thead><tr><th>Фото</th><th>№</th>${mode5?'<th>Лиц. №</th>':''}<th>Фамилия</th><th>Имя</th><th>Поз.</th><th>Рост</th><th title="Стартовый состав">Старт</th><th></th></tr></thead><tbody></tbody><tfoot><tr class="quick-row"><td></td><td><input class="n" data-quick="num" inputmode="numeric" placeholder="№" aria-label="Номер нового игрока"></td><td colspan="${mode5?6:5}"><input data-quick="name" placeholder="Имя Фамилия" aria-label="Имя и фамилия нового игрока"></td><td><button type="button" class="ok" data-action="quick">↵</button></td></tr></tfoot></table></div>
      <p class="small muted quick-help" data-start-help></p><div class="row roster-tools"><button type="button" data-action="add">+ Игрок</button><button type="button" data-action="file">Загрузить Excel / CSV</button><button type="button" data-action="paste">Вставить из таблицы</button>${this.opts.clear ? '<span class="sp grow"></span><button type="button" class="bad" data-action="clear">Очистить состав</button>' : ''}</div><p class="small muted">Колонки в файле: №, Фамилия, Имя, Позиция, Рост, Год, Фото, Старт. Для фото нажмите на квадрат или перетащите файл.</p>`;
      this.renderRows();
    }
    renderRows() {
      const input=(key,p,label,style='')=>`<td><input class="${style}" data-pf="${key}" aria-label="${label}" value="${esc(p[key])}"></td>`;
      const starters = new Set(this.players.filter(p=>p.starter).slice(0,this.limit()).map(p=>p.id));
      this.root.querySelector('tbody').innerHTML=this.players.map(p=>`<tr data-player-id="${esc(p.id)}" class="${starters.has(p.id)?'is-starter':''}"><td class="ph"><span class="player-media">${this.asset('photo',p.photo,p.id)}</span></td>${input('num',p,'Номер','n')}${this.mode==='5x5'?input('license',p,'Номер лицензии','lic'):''}${input('last',p,'Фамилия')}${input('first',p,'Имя')}${input('pos',p,'Позиция','p')}${input('height',p,'Рост','h')}<td><input type="checkbox" data-pf="starter" aria-label="В стартовом составе" ${p.starter?'checked':''}></td><td class="x"><button type="button" data-del-player="${esc(p.id)}" title="Удалить игрока" aria-label="Удалить игрока">✕</button></td></tr>`).join('');
      this.count();
    }
    count() {
      const start=this.players.filter(p=>p.starter).length;
      this.root.querySelector('[data-roster-count]').textContent=`(${this.players.length})`;
      const limit=this.limit(), starters=new Set(this.players.filter(p=>p.starter).slice(0,limit).map(p=>p.id));
      this.root.querySelectorAll('tr[data-player-id]').forEach(row=>row.classList.toggle('is-starter',starters.has(row.dataset.playerId)));
      this.root.querySelector('[data-start-help]').textContent=`Старт: ${Math.min(start,limit)}/${limit}${start>limit ? ` (${start} отмечено, играют первые ${limit})` : ''} · Номер → Tab → Имя Фамилия → Enter`;
    }
    input(event) {
      const el=event.target;
      if (el.matches('[data-format]') && event.type==='change') { this.mode=el.value;this.push({rosterMode:el.value});this.render();return; }
      if (!(el.dataset.pf || el.dataset.tf)) return;
      const toggle=el.type==='checkbox';
      if (event.type !== (toggle || el.type==='color' ? 'change' : 'input')) return;
      const val=toggle?el.checked:el.value;
      if (el.dataset.tf) {
        if(el.dataset.tf==='color')this.root.style.setProperty('--team-color',val);
        this.push({[el.dataset.tf]:val});return;
      }
      const row=el.closest('[data-player-id]'), pid=row.dataset.playerId;
      this.push({players:this.players.map(p=>p.id===pid?{...p,[el.dataset.pf]:val}:p)});
      if (toggle) { row.classList.toggle('is-starter',val); this.count(); }
    }
    quickAdd() {
      const num=this.root.querySelector('[data-quick=num]'), name=this.root.querySelector('[data-quick=name]');
      if (!num.value.trim() || !name.value.trim()) { (num.value.trim()?name:num).focus(); return; }
      const p={id:BS.uid(),num:num.value.trim(),...names(name.value),photo:'',starter:this.players.filter(x=>x.starter).length<this.limit()};
      this.push({players:[...this.players,p]});this.renderRows();num.value=name.value='';num.focus();
    }
    applyImport(data,replace) {
      const old=this.players, key=p=>`${p.num}|${(p.last || '').trim().toLowerCase()}`;
      const byKey=new Map(old.map(p=>[key(p),p]));
      const out=replace?[]:old.slice();
      for(const row of data.players || []) {
        const prev=byKey.get(key(row));
        const p={...prev,...row,id:prev?.id || BS.uid(),photo:row.photo || prev?.photo || ''};
        const at=out.findIndex(x=>x.id===p.id);if(at>=0)out[at]=p;else out.push(p);
        byKey.set(key(p),p);
      }
      const delta={players:out};if(data.coach && (this.opts.coachOverride || !this.model.coach))delta.coach=data.coach;
      this.push(delta);this.renderRows();if(delta.coach)this.root.querySelector('[data-tf=coach]').value=delta.coach;
    }
    setMedia(kind,id,url) {
      if(kind==='logo') { this.push({logo:url}); this.root.querySelector('[data-logo-box]').innerHTML=this.asset('logo',url)+'<button type="button" data-action="logo">Загрузить</button>'; }
      else if(this.players.some(p=>p.id===id)) { this.push({players:this.players.map(p=>p.id===id?{...p,photo:url}:p)}); this.renderRows(); }
    }
    async upload(el,file) {
      try { if(file.type && !file.type.startsWith('image/')) throw Error('Выберите изображение');
        const kind=el.dataset.media, pid=el.dataset.player;
        const url=await BS.upload(file,kind==='logo'?'logos':'players');this.setMedia(kind,pid,url);
      } catch(e) { BS.toast('Ошибка загрузки: '+e.message); }
    }
    async click(e) {
      const b=e.target.closest('button');if (!b) return;
      if(b.dataset.removeMedia) return this.setMedia(b.dataset.removeMedia,b.dataset.player,'');
      if(b.dataset.delPlayer) {
        const p=this.players.find(x=>x.id===b.dataset.delPlayer);
        if (p && (!this.opts.mayDelete || this.opts.mayDelete(p))) { this.push({players:this.players.filter(x=>x.id!==p.id)});this.renderRows(); }
        return;
      }
      if(b.dataset.media || b.dataset.action==='logo') { const el=b.dataset.media?b:this.root.querySelector('[data-media=logo]');const f=await pickFile('image/*');if(f)this.upload(el,f);return; }
      switch(b.dataset.action) {
        case 'quick': return this.quickAdd();
        case 'add': return this.root.querySelector('[data-quick=num]').focus();
        case 'paste': return importDialog(this);
        case 'file': { try {const f=await pickFile('.xlsx,.csv,.tsv,.txt');if(f && this.root.isConnected)importDialog(this,await parseFile(f));} catch(err){BS.toast('Ошибка импорта: '+err.message);}break; }
        case 'clear': if(this.opts.clear?.()) { this.push({players:[]});this.renderRows(); } break;
      }
    }
  }
  window.TeamEditor={Editor,colors};
})();
