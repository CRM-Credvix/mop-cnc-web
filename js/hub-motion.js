/* Credvix HUB | Coordinated motion. No network, auth or data operations. */
(() => {
  'use strict';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const rootStyle=getComputedStyle(document.documentElement);
  const ms=name=>Number.parseFloat(rootStyle.getPropertyValue(name));
  const timing={fast:ms('--cvx-duration-fast'),normal:ms('--cvx-duration-normal'),enter:ms('--cvx-duration-enter'),exit:ms('--cvx-duration-exit'),stagger:ms('--cvx-motion-stagger')};
  const ease=rootStyle.getPropertyValue('--cvx-ease').trim();
  const cards='.card,.metric-card,.cvx-card,.cvx-metric,.dna-card,.dna-stat-card,.hub-quick';
  const counters='.metric-card strong,.cvx-metric strong,.dna-stat-card strong';
  const tableSelector='#historyTableBody,#recentTableBody,#filaCadastroRows,#dnaRecentRows,#dnaQueueRows,#dnaAuditRows';
  const controls='.button,.cvx-btn,.dna-button,.theme-choice,.table-action,.hub-quick,.mop-nav__item,.combo-option';
  const seen=new WeakSet(),values=new WeakMap(),running=new Map(),covers=new WeakMap(),panelChanges=new WeakMap();
  const entry=[{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}];
  function animate(el,keyframes,duration=timing.enter,delay=0,fill='none'){
    if(!el||reduced.matches||!el.isConnected||typeof el.animate!=='function')return null;
    const previous=running.get(el);if(previous)previous.cancel();
    const animation=el.animate(keyframes,{duration,delay,easing:ease,fill});
    running.set(el,animation);
    const cleanup=()=>{if(running.get(el)===animation)running.delete(el);};
    animation.addEventListener('finish',()=>{if(fill!=='forwards')cleanup();},{once:true});
    animation.addEventListener('cancel',cleanup,{once:true});
    return animation;
  }
  function cancel(el){running.get(el)?.cancel();}
  async function leave(el,signal){
    if(signal?.aborted||!el)return null;
    const animation=animate(el,[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-12px)'}],timing.exit,0,'forwards');
    if(!animation)return null;
    const abort=()=>animation.cancel();
    signal?.addEventListener('abort',abort,{once:true});
    try{await animation.finished;}catch(_){}finally{signal?.removeEventListener('abort',abort);}
    return animation;
  }
  function enter(el){
    if(!el)return;
    el.classList.add('hub-motion-managed');
    animate(el,entry,timing.enter);
    // Stagger only direct content sections, and cap delay to avoid slow UI.
    const children=[...el.children].filter(n=>n.matches('section,article,nav,.card,.cvx-page-title,.dna-banner')&&n.getClientRects().length);
    children.slice(0,5).forEach((n,i)=>animate(n,[{opacity:.65},{opacity:1}],timing.normal,i*timing.stagger,'backwards'));
  }
  async function switchPanel(current,change,findNext){
    if(!current||reduced.matches||typeof current.animate!=='function'){change();return;}
    const parent=current.parentElement;
    const old=panelChanges.get(parent);old?.abort();
    const controller=new AbortController();panelChanges.set(parent,controller);
    const a=await leave(current,controller.signal);
    if(controller.signal.aborted){a?.cancel();return;}
    try{
      if(!current.isConnected||current.hidden||current.matches('.dna-stage:not(.active)'))return;
      change();
      const next=findNext();
      if(next){next.classList.add('hub-motion-panel-managed');enter(next);}
    }finally{a?.cancel();if(panelChanges.get(parent)===controller)panelChanges.delete(parent);}
  }
  window.HUB_MOTION={leave,enter,cancel,switchPanel};

  function trackCounter(el){
    const text=el.textContent.trim(),previous=values.get(el);values.set(el,text);
    if(previous===text||!/^\d+(?:[.,]\d+)*$/.test(text)||!el.getClientRects().length)return;
    animate(el,[{opacity:.40,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],timing.normal);
  }
  const intersection='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    let delay=0;
    for(const e of entries){
      if(!e.isIntersecting)continue;
      intersection.unobserve(e.target);
      if(reduced.matches||document.documentElement.classList.contains('hub-route-changing'))continue;
      // A card may already be partly visible when the observer fires.
      // Do not hide it again or restart an existing entry cascade.
      if(running.has(e.target))continue;
      animate(e.target,[{opacity:.78,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],timing.normal,Math.min(delay,timing.stagger*3));delay+=timing.stagger;
    }
  },{threshold:.06}):null;
  function visit(root){
    if(root.nodeType!==1)return;
    const found=selector=>[...(root.matches(selector)?[root]:[]),...root.querySelectorAll(selector)];
    for(const el of found(cards)){
      if(seen.has(el))continue;seen.add(el);
      if(reduced.matches||!intersection)continue;
      const rect=el.getBoundingClientRect();
      if(rect.width&&rect.height&&rect.top>innerHeight+12)intersection.observe(el);
    }
    found(counters).forEach(trackCounter);
    found(tableSelector).forEach(trackTable);
  }
  function trackTable(body){
    const wrap=body.closest('.table-wrap,.cvx-table-scroll,.dna-table-shell');
    if(!wrap)return;
    const existing=covers.get(body);
    const initialRows=!body.rows.length||[...body.rows].every(row=>row.cells.length===1&&row.cells[0].colSpan>1);
    if(body.getAttribute('aria-busy')==='true'&&(body.querySelector('.hub-skeleton')||initialRows)){
      if(existing||reduced.matches)return;
      const cover=document.createElement('div');cover.className='hub-load-cover';cover.setAttribute('aria-hidden','true');
      for(let i=0;i<6;i++){const line=document.createElement('span');line.className='hub-skeleton';cover.append(line);}
      covers.set(body,cover);wrap.append(cover);
    }else if(existing){
      covers.delete(body);existing.classList.add('is-leaving');
      const remove=()=>existing.remove();
      existing.addEventListener('transitionend',remove,{once:true});setTimeout(remove,timing.normal+timing.fast);
      if(!reduced.matches)animate(body,[{opacity:.3},{opacity:1}],timing.normal);
    }
  }
  const observer=new MutationObserver(records=>{
    const tables=new Set(),numbers=new Set();
    for(const record of records){
      const target=record.target.nodeType===1?record.target:record.target.parentElement;
      if(target){
        const number=target.closest(counters);if(number)numbers.add(number);
        const table=target.closest(tableSelector);if(table)tables.add(table);
      }
      for(const n of record.addedNodes)if(n.nodeType===1&&!n.closest('.hub-load-cover,.hub-motion-ripple'))visit(n);
      for(const n of record.removedNodes)if(n.nodeType===1&&intersection){
        if(n.matches(cards))intersection.unobserve(n);n.querySelectorAll(cards).forEach(el=>intersection.unobserve(el));
      }
    }
    numbers.forEach(trackCounter);tables.forEach(trackTable);
  });
  visit(document.body);
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-busy'],characterData:true});

  document.addEventListener('click',event=>{
    if(reduced.matches||event.button!==0||event.detail===0)return;
    const target=event.target instanceof Element?event.target.closest(controls):null;
    if(!target||target.matches(':disabled,[aria-disabled="true"]')||target.closest('dialog'))return;
    const r=target.getBoundingClientRect();if(!r.width||!r.height)return;
    const x=Math.max(0,Math.min(r.width,event.clientX-r.left)),y=Math.max(0,Math.min(r.height,event.clientY-r.top));
    const radius=Math.hypot(Math.max(x,r.width-x),Math.max(y,r.height-y));
    const layer=document.createElement('div');layer.className='hub-motion-ripple';layer.setAttribute('aria-hidden','true');
    const style=getComputedStyle(target);
    Object.assign(layer.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',borderRadius:style.borderRadius,color:style.color});
    const circle=document.createElement('span');
    Object.assign(circle.style,{left:x+'px',top:y+'px',width:2*radius+'px',height:2*radius+'px'});
    layer.append(circle);document.body.append(layer);
    const remove=()=>layer.remove();circle.addEventListener('animationend',remove,{once:true});setTimeout(remove,timing.normal+timing.fast);
  },{capture:true,passive:true});
  let documentLeaving=false;
  // Cross-document fallback for browsers without native page-swap events.
  // Login, logout, downloads and external destinations remain immediate.
  document.addEventListener('click',event=>{
    if(reduced.matches||'onpageswap' in window||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const link=event.target instanceof Element?event.target.closest('a[href]'):null;
    if(!link||link.target||link.hasAttribute('download'))return;
    const url=new URL(link.href,location.href),file=u=>u.pathname.split('/').pop();
    const modules=new Set(['app.html','historico.html','pedido.html','cadastro-colaboradores.html','perfis-dna.html']);
    const emission=new Set(['app.html','historico.html','pedido.html']);
    const current=new URL(location.href);
    if(url.origin!==current.origin||url.pathname===current.pathname||!modules.has(file(url))||!modules.has(file(current))||(emission.has(file(url))&&emission.has(file(current))))return;
    const main=document.querySelector('.app-main main.content');
    if(!main||main.querySelector('form[aria-busy="true"]'))return;
    event.preventDefault();
    if(documentLeaving)return;documentLeaving=true;
    void leave(main).then(a=>{try{location.assign(url.href);}catch(_){a?.cancel();documentLeaving=false;}});
  });
  window.addEventListener('pageshow',event=>{if(event.persisted){documentLeaving=false;cancel(document.querySelector('.app-main main.content'));}});
  reduced.addEventListener?.('change',()=>{
    if(!reduced.matches)return;
    for(const a of running.values())a.cancel();running.clear();
    document.querySelectorAll('.hub-motion-ripple,.hub-load-cover').forEach(el=>el.remove());
  });
})();
