const icons = {
  edit:'M4 16v4h4L20 8l-4-4ZM14 6l4 4',
  remove:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  copy:'M8 8h12v12H8ZM16 4H4v12',
  flag:'M5 21V4m0 1c5-5 9 5 15 0v10c-6 5-10-5-15 0',
  more:'M5 12h1m5 0h1m5 0h1'
};
export const icon=kind=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[kind]??icons.more}"/></svg>`;

export function menu(actions, label='Действия', extra='') {
  if (!actions) return '';
  return `<details class="live-menu ${extra}"><summary role="button" aria-expanded="false" title="${label}" aria-label="${label}">${icon('more')}</summary><div class="live-menu-items">${actions}</div></details>`;
}

export function action(dispatch, name, label, id, escape, {primary=false, icon:kind, danger=false, attrs=''}={}) {
  return `<button class="button ${primary?'primary':'secondary'}${danger?' live-danger':''}" type="button" data-${dispatch}-action="${name}" data-id="${escape(id)}" ${attrs}>${kind?icon(kind):''}${label}</button>`;
}

export function avatar(user, escape) {
  const initials=(user.name||user.username||'').trim().split(/\s+/).slice(0,2).map(part=>[...part][0]).join('').toLocaleUpperCase('ru');
  return user.avatarFileId
    ? `<img class="live-avatar" src="/api/v1/files/${encodeURIComponent(user.avatarFileId)}" width="40" height="40" alt="">`
    : `<span class="live-avatar" aria-hidden="true">${escape(initials||'⌂')}</span>`;
}

export const heading=(title, controls='', description='')=>`<header class="live-heading"><div><h1>${title}</h1>${description?`<p>${description}</p>`:''}</div>${controls?`<div class="live-actions">${controls}</div>`:''}</header>`;

const moneySpace = String.raw`[ \u00a0\u202f]`;
const moneyInteger = String.raw`(?:[0-9]{1,10}|[0-9]{1,3}(${moneySpace})[0-9]{3}(?:\1[0-9]{3})?|[0-9](${moneySpace})[0-9]{3}(?:\2[0-9]{3}){2})`;
const moneyNumber = `${moneyInteger}(?:${moneySpace}*[.,]${moneySpace}*[0-9]{1,2})?`;
const moneyPattern = `${moneySpace}*(?:${moneyNumber}${moneySpace}*)?`;
const moneyFormat = new RegExp('^(?:'+moneyPattern+')$','v');
const moneyAttributes = pattern=>`inputmode="decimal" pattern="${pattern}" data-money`;
export const moneyInput = moneyAttributes(moneyPattern);
export const moneyFormatError = 'Введите сумму в рублях, до двух знаков после запятой. Проверьте пробелы между разрядами.';
export function moneyField(field,label,name,value='',{required=false,disabled=false}={}) {
  const input=required?moneyAttributes(`${moneySpace}*${moneyNumber}${moneySpace}*`)+ ' required':moneyInput;
  return field(label,name,value,'text',`${input} aria-describedby="help-${name} error-${name}"${disabled?' disabled':''}`,'Например, 1 200,50');
}
export function showMoneyFormatError(event) {
  const input=event.target;
  if (!input.matches?.('input[data-money]')) return;
  event.preventDefault();
  const message=input.validity.valueMissing||/^[ \u00a0\u202f]*$/.test(input.value)?'Введите сумму в рублях':moneyFormatError;
  const error=input.form.querySelector('#error-'+CSS.escape(input.name));
  error.textContent=message;
  input.setAttribute('aria-invalid','true');
  if(input.form.querySelector('input:invalid, select:invalid, textarea:invalid')===input) input.focus();
}
export const expenseLimit = 100000000n;
export const decimalMoney = value=>value==null||value===''?'':(BigInt(value)/100n)+','+String(BigInt(value)%100n).padStart(2,'0');
export function minorUnits(value,{max=999999999999n,positive=false,required=positive}={}) {
  if (!moneyFormat.test(value)) throw new Error(moneyFormatError);
  const [whole,fraction='']=value.replace(/[ \u00a0\u202f]/g,'').split(/[.,]/);
  if (!whole) {
    if (required) throw new Error('Введите сумму в рублях');
    return '';
  }
  const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  if (cents>max) throw new Error('Сумма превышает допустимый предел');
  if (positive&&cents===0n) throw new Error('Введите сумму больше нуля');
  return String(cents);
}

export function mountMenus() {
  let opened, openingPoint, touch, pressedRow, timer, suppressClick=false;
  const summary=menu=>menu.firstElementChild;
  function close(focus=false) {
    if (!opened) return;
    if (focus) summary(opened).focus({preventScroll:true});
    opened.open=false;
    summary(opened).setAttribute('aria-expanded','false');
    opened=null;
  }
  function position(menu, point) {
    const box=menu.lastElementChild, rect=summary(menu).getBoundingClientRect();
    const nav=document.querySelector('.cabinet-bottom')?.getBoundingClientRect();
    const bottom=nav?.height&&nav.top>rect.top?Math.min(nav.top,innerHeight):innerHeight;
    if(!point&&(rect.bottom<=0||rect.top>=bottom)) return close();
    box.style.maxHeight=Math.max(0,bottom-16)+'px';
    const x=point?.x??rect.right-box.offsetWidth;
    const y=point?.y??(rect.bottom+4+box.offsetHeight<=bottom-8?rect.bottom+4:rect.top-box.offsetHeight-4);
    box.style.left=Math.max(8,Math.min(x,innerWidth-box.offsetWidth-8))+'px';
    box.style.top=Math.max(8,Math.min(y,bottom-box.offsetHeight-8))+'px';
  }
  function open(menu, point, focus=true) {
    if (opened!==menu) close();
    opened=menu;
    openingPoint=point;
    menu.open=true;
    summary(menu).setAttribute('aria-expanded','true');
    position(menu,point);
    if (focus&&opened) menu.lastElementChild.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  }
  document.addEventListener('click',event=>{
    if (suppressClick) {suppressClick=false;event.preventDefault();event.stopPropagation();return;}
    const trigger=event.target.closest('.live-menu > summary');
    if (trigger) {
      event.preventDefault();
      if (opened===trigger.parentElement) close(true);
      else open(trigger.parentElement);
    } else if (event.target.closest('.live-menu-items button')) close(true);
    else if (opened&&!opened.contains(event.target)) close();
  },true);
  document.addEventListener('focusin',event=>{if(opened&&!opened.contains(event.target))close();});
  document.addEventListener('keydown',event=>{
    if (!opened) return;
    const modal=event.target.closest?.('dialog[open]');
    if (!opened.isConnected||!opened.open||modal&&!modal.contains(opened)) {
      close();
      return;
    }
    if (event.key==='Escape') {event.preventDefault();event.stopPropagation();close(true);return;}
    if (!opened.contains(event.target)||!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const buttons=[...opened.querySelectorAll('button:not(:disabled)')];
    if (!buttons.length) return;
    const index=buttons.indexOf(document.activeElement);
    event.preventDefault();
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:
      (index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus({preventScroll:true});
  },true);
  document.addEventListener('contextmenu',event=>{
    const menu=event.target.closest('[data-message-row]')?.querySelector('.live-menu');
    if (!menu||String(window.getSelection())) return;
    event.preventDefault();
    open(menu,event.detail===0&&!event.clientX&&!event.clientY?null:{x:event.clientX,y:event.clientY});
  });
  function clearTouch() {
    clearTimeout(timer);
    if(pressedRow) delete pressedRow.dataset.menuPress;
    pressedRow=null;
    touch=null;
  }
  document.addEventListener('pointerdown',event=>{
    clearTouch();
    suppressClick=false;
    const row=event.target.closest('[data-message-row]');
    const menu=row?.querySelector('.live-menu');
    if (event.pointerType!=='touch'||!event.isPrimary||!menu||event.target.closest('summary,button,a')) return;
    pressedRow=row;
    pressedRow.dataset.menuPress='';
    touch={x:event.clientX,y:event.clientY};
    timer=setTimeout(()=>{
      if (menu.isConnected&&!String(window.getSelection())) {suppressClick=true;open(menu,touch,false);}
    },550);
  },{passive:true});
  document.addEventListener('pointermove',event=>{
    if (touch&&Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>10) clearTouch();
  },{passive:true});
  for(const type of ['pointerup','pointercancel']) document.addEventListener(type,clearTouch,{passive:true});
  window.addEventListener('resize',()=>close(true));
  document.addEventListener('scroll',event=>{
    if(!opened||opened.contains(event.target)) return;
    if(openingPoint||!opened.isConnected) close();
    else position(opened);
  },true);
}
