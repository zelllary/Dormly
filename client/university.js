import {api,request} from './api.js';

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
        <button type="button" class="button secondary" data-university-next hidden>Показать ещё</button>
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
    const more=picker.querySelector('[data-university-next]');
    const known=new Map();
    let timer, revision=0, nextCursor=null;
    const remember=rows=>{
      for(const row of rows) known.set(row.id,row);
      const current=known.get(value.value);
      caption.textContent=current?.name??(value.value?'Ранее выбранный вуз':picker.dataset.empty);
      summary.setAttribute('aria-label','Выбрать вуз · '+caption.textContent);
      clear.hidden=!value.value;
      return rows;
    };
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
    async function search(append=false) {
      const stamp=++revision;
      const params=new URLSearchParams({query:query.value.trim()});
      if(append&&nextCursor) params.set('cursor',nextCursor);
      if(!append) {list.replaceChildren();nextCursor=null;}
      status.textContent='Загрузка вузов…';
      retry.hidden=true;
      more.hidden=true;
      try {
        const {data:rows,meta}=await request('/universities?'+params);
        if(stamp!==revision||!details.open) return;
        remember(rows);
        nextCursor=meta.nextCursor;
        more.hidden=!nextCursor;
        status.textContent=list.children.length||rows.length?'':'По этому запросу ничего не найдено';
        const firstNew=list.children.length;
        for(const row of rows) {
          const item=document.createElement('li');
          const button=document.createElement('button');
          button.type='button';
          const name=row.shortName&&row.shortName!==row.name?row.shortName+' · '+row.name:row.name;
          button.textContent=row.city?name+' · '+row.city:name;
          button.setAttribute('aria-pressed',String(row.id===value.value));
          button.addEventListener('click',()=>choose(row.id));
          item.append(button);
          list.append(item);
        }
        if (append) list.children[firstNew]?.firstElementChild.focus();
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
      more.hidden=true;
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
    more.addEventListener('click',()=>{void search(true);});
    clear.addEventListener('click',()=>choose(''));
    remember([]);
    if(value.value) void api('/universities/'+encodeURIComponent(value.value)).then(row=>remember([row])).catch(()=>{});
  }
}
