/* Credvix HUB | progressive motion, no API calls or navigation hooks. */
(() => {
  'use strict';
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const cards='.card,.metric-card,.cvx-card,.cvx-metric,.dna-card,.dna-stat-card,.hub-quick';
  const counters='.metric-card strong,.cvx-metric strong,.dna-stat-card strong';
  const controls='.button,.cvx-btn,.dna-button,.theme-choice,.table-action,.hub-quick,.mop-nav__item,.combo-option';
  const observed=new WeakSet();
  const values=new WeakMap();
  const running=new Map();
  const ease='cubic-bezier(.2,.75,.25,1)';
  let intersection=null;

  // The text remains the actual value from the server, including for AT.
  // Only the visual appearance of that value is animated.
  function animate(el,keyframes,duration=240){
    if(reduced.matches||!el.isConnected||typeof el.animate!=='function')return;
    running.get(el)?.cancel();
    const a=el.animate(keyframes,{duration,easing:ease});
    running.set(el,a);
    const cleanup=()=>{if(running.get(el)===a)running.delete(el);};
    a.addEventListener('finish',cleanup,{once:true});
    a.addEventListener('cancel',cleanup,{once:true});
  }
  function trackCounter(el){
    const text=el.textContent.trim();
    const previous=values.get(el);
    values.set(el,text);
    if(previous===undefined||previous===text||!/^\d+(?:[.,]\d+)*$/.test(text)||!el.getClientRects().length)return;
    animate(el,[{opacity:.55,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],240);
  }
  if('IntersectionObserver' in window){
    intersection=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        intersection.unobserve(entry.target);
        animate(entry.target,[{opacity:.78,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],300);
      }
    },{threshold:.08});
  }
  function visit(root){
    if(root.nodeType!==1)return;
    const found=selector=>[...(root.matches(selector)?[root]:[]),...root.querySelectorAll(selector)];
    for(const el of found(cards)){
      if(observed.has(el))continue;
      observed.add(el);
      if(reduced.matches||!intersection)continue;
      const rect=el.getBoundingClientRect();
      // No opacity-zero holding state, including if JS is disabled.
      // Only below-fold elements receive scroll-entry motion.
      if(rect.width>0&&rect.height>0&&rect.top>innerHeight)intersection.observe(el);
    }
    for(const el of found(counters))trackCounter(el);
  }

  const observer=new MutationObserver(records=>{
    for(const record of records){
      if(record.target.nodeType===1){
        const el=record.target.closest(counters);
        if(el)trackCounter(el);
      }
      for(const node of record.addedNodes)if(node.nodeType===1)visit(node);
      for(const node of record.removedNodes)if(node.nodeType===1&&intersection){
        if(node.matches(cards))intersection.unobserve(node);
        node.querySelectorAll(cards).forEach(el=>intersection.unobserve(el));
      }
    }
  });
  visit(document.body);
  observer.observe(document.body,{childList:true,subtree:true});

  // Ripple is a non-interactive overlay, never a child of a control.
  // It cannot change labels, hit-testing, click events or form submissions.
  document.addEventListener('click',event=>{
    if(reduced.matches||event.button!==0||event.detail===0)return;
    const target=event.target instanceof Element?event.target.closest(controls):null;
    if(!target||target.closest('.mop-nav__item,.cvx-tabs,.dna-local-tabs')||target.matches(':disabled,[aria-disabled="true"]')||target.closest('dialog'))return;
    const rect=target.getBoundingClientRect();
    if(rect.width<=0||rect.height<=0)return;
    const x=Math.max(0,Math.min(rect.width,event.clientX-rect.left));
    const y=Math.max(0,Math.min(rect.height,event.clientY-rect.top));
    const radius=Math.hypot(Math.max(x,rect.width-x),Math.max(y,rect.height-y));
    const layer=document.createElement('div');
    layer.className='hub-motion-ripple';
    layer.setAttribute('aria-hidden','true');
    const style=getComputedStyle(target);
    Object.assign(layer.style,{left:rect.left+'px',top:rect.top+'px',
      width:rect.width+'px',height:rect.height+'px',borderRadius:style.borderRadius,color:style.color});
    const circle=document.createElement('span');
    Object.assign(circle.style,{left:x+'px',top:y+'px',width:2*radius+'px',height:2*radius+'px'});
    layer.append(circle);document.body.append(layer);
    const remove=()=>layer.remove();
    circle.addEventListener('animationend',remove,{once:true});
    // Fallback cleanup if the browser suppresses an animation event.
    window.setTimeout(remove,400);
  },{capture:true,passive:true});

  reduced.addEventListener?.('change',()=>{
    if(!reduced.matches)return;
    for(const a of running.values())a.cancel();
    running.clear();
    document.querySelectorAll('.hub-motion-ripple').forEach(el=>el.remove());
  });
})();
