import {api} from './api.js';

export function universityPicker(value,h,empty='Не выбран') {
  return `<div class="university-picker" data-university-picker data-empty="${h(empty)}">
    <span class="university-label">Вуз</span>
    <input type="hidden" name="universityId" value="${h(value??'')}">
    <details><summary class="button secondary" role="button" aria-expanded="false" aria-label="Выбрать вуз"><span>${value?'Вуз выбран':h(empty)}</span></summary>
      <div class="university-results">
        <label for="university-query">Поиск вуза по названию</label>
        <input id="university-query" type="search" maxlength="80" autocomplete="off">
        <p role="status"></p><button type="button" class="button secondary" data-university-retry hidden>Повторить поиск</button>
        <ul aria-label="Доступные вузы"></ul>
        <button type="button" class="button secondary" data-university-clear>Очистить выбор</button>
      </div>
    </details>
  </div>`;
}

export function mountUniversityPickers(root) {
  for (const picker of root.querySelectorAll('[data-university-picker]')) {
    const details=picker.querySelector('details');
    const summary=details.querySelector('summary');
    const caption=summary.querySelector('span');
    const value=picker.querySelector('input[type=hidden]');
    const query=picker.querySelector('input[type=search]');
    const status=picker.querySelector('[role=status]');
    const list=picker.querySelector('ul');
    const retry=picker.querySelector('[data-university-retry]');
    const clear=picker.querySelector('[data-university-clear]');
    const known=new Map();
    let catalog, timer, revision=0;
    const remember=rows=>{
      for(const row of rows) known.set(row.id,row);
      const current=known.get(value.value);
      caption.textContent=current?.name??(value.value?'Ранее выбранный вуз':picker.dataset.empty);
      summary.setAttribute('aria-label','Выбрать вуз · '+caption.textContent);
      clear.hidden=!value.value;
      return rows;
    };
    function initial() {
      catalog??=api('/universities').then(remember).catch(error=>{catalog=null;throw error;});
      return catalog;
    }
    function closePicker() {
      details.open=false;
      summary.setAttribute('aria-expanded','false');
      summary.focus({preventScroll:true});
    }
    function choose(id) {
      const changed=value.value!==id;
      value.value=id;
      remember([]);
      closePicker();
      if(changed) value.dispatchEvent(new Event('change',{bubbles:true}));
    }
    async function search() {
      const stamp=++revision;
      const text=query.value.trim();
      status.textContent='Загрузка вузов…';
      retry.hidden=true;
      list.replaceChildren();
      try {
        const [rows]=await (text
          ? Promise.all([api('/universities?'+new URLSearchParams({query:text})).then(remember),initial().catch(()=>{})])
          : Promise.all([initial()]));
        if(stamp!==revision||!details.open) return;
        // Keep exact substring matches already received from the server, even on databases with an ASCII-only lower().
        const matches=new Map(rows.map(row=>[row.id,row]));
        if(text) for(const row of known.values()) {
          if(row.name.toLocaleLowerCase('ru').includes(text.toLocaleLowerCase('ru'))) matches.set(row.id,row);
        }
        status.textContent=matches.size?'':'По этому названию ничего не найдено';
        for(const row of matches.values()) {
          const item=document.createElement('li');
          const button=document.createElement('button');
          button.type='button';
          button.textContent=row.city?`${row.name} · ${row.city}`:row.name;
          button.setAttribute('aria-pressed',String(row.id===value.value));
          button.addEventListener('click',()=>choose(row.id));
          item.append(button);
          list.append(item);
        }
      } catch {
        if(stamp!==revision||!details.open) return;
        status.textContent='Не удалось загрузить список вузов';
        retry.hidden=false;
      }
    }
    details.addEventListener('toggle',()=>{
      clearTimeout(timer);
      summary.setAttribute('aria-expanded',String(details.open));
      if(!details.open) {revision++;return;}
      query.focus();
      void search();
    });
    query.addEventListener('input',()=>{
      clearTimeout(timer);
      revision++;
      list.replaceChildren();
      status.textContent='Поиск вузов…';
      retry.hidden=true;
      timer=setTimeout(search,180);
    });
    query.addEventListener('keydown',event=>{
      if(event.key==='Enter') {
        event.preventDefault();
        if(list.querySelector('button')) list.querySelector('button').focus();
        else {clearTimeout(timer);void search();}
      }
    });
    picker.addEventListener('keydown',event=>{
      if(!details.open) return;
      if(event.key==='Escape') {
        event.preventDefault();
        closePicker();
      }
      if(!['ArrowDown','ArrowUp'].includes(event.key)||(event.target!==query&&!list.contains(event.target))) return;
      const buttons=[...list.querySelectorAll('button')];
      if(!buttons.length) return;
      event.preventDefault();
      const index=buttons.indexOf(event.target);
      if(index<0) (event.key==='ArrowDown'?buttons[0]:buttons.at(-1)).focus();
      else if(index===0&&event.key==='ArrowUp') query.focus();
      else buttons[Math.min(index+(event.key==='ArrowDown'?1:-1),buttons.length-1)].focus();
    });
    retry.addEventListener('click',()=>{query.focus();void search();});
    clear.addEventListener('click',()=>choose(''));
    remember([]);
    if(value.value) void initial().catch(()=>{});
  }
}
