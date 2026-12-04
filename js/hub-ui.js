/* Presentation-only enhancements. No auth or database calls. */
(() => {
  'use strict';
  const paths={
    overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    app:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    history:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/><path d="M12 7v5l3 2"/>',
    help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
    cadastro:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m-3-3h6"/>',
    gestao:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>'
  };
  function enhance(){
    document.querySelectorAll('.mop-nav__item').forEach(el=>{
      const icon=el.querySelector('.mop-nav__icon'),path=paths[el.dataset.mopRoute];
      if(icon&&path&&!icon.querySelector('svg'))icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
    });
    document.querySelectorAll('.table-action:not([aria-label])').forEach(el=>el.setAttribute('aria-label','Ver detalhes do pedido'));
  }
  let timer,toast,lastFeedback='';
  function dismissToast(node){
    if(!node||!node.isConnected||node.classList.contains('hub-toast-leaving'))return;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){node.remove();return;}
    node.classList.add('hub-toast-leaving');
    const remove=()=>node.remove();node.addEventListener('animationend',remove,{once:true});setTimeout(remove,Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cvx-duration-exit'))+50);
  }
  function notify(message,error){
    clearTimeout(timer);
    const previous=toast;
    // Do not steal focus or keep stale notices when navigating away.
    if(previous?.contains(document.activeElement))previous.remove();
    else dismissToast(previous);
    toast=document.createElement('div');toast.className='hub-toast';toast.dataset.error=String(error);
    // The original inline alert is the single live region.
    const text=document.createElement('span');text.textContent=message;
    const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Fechar notificação');
    const currentToast=toast;
    close.addEventListener('click',()=>{clearTimeout(timer);dismissToast(currentToast);});
    toast.append(text,close);document.body.append(toast);
    if(!error)timer=setTimeout(()=>{if(!currentToast.contains(document.activeElement))dismissToast(currentToast);},6500);
  }
  let feedbackNode=null;
  const observer=new MutationObserver(()=>{
    enhance();
    const f=document.getElementById('requestFeedback');
    if(f!==feedbackNode){feedbackNode=f;lastFeedback='';document.querySelectorAll('.hub-toast').forEach(node=>node.remove());}
    if(f&&!f.hidden&&f.textContent.trim()){
      const key=f.className+'|'+f.textContent.trim();
      if(key!==lastFeedback){lastFeedback=key;notify(f.textContent.trim(),f.classList.contains('error'));}
    }else lastFeedback='';
  });
  enhance();observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']});
  if(location.pathname.endsWith('/primeiro-acesso.html')&&new URLSearchParams(location.search).get('modo')==='recuperar'){
    document.title='Recuperar senha | CREDVIX HUB';
    document.querySelector('.login-card .eyebrow').textContent='RECUPERAÇÃO DE SENHA';
    document.getElementById('first-title').textContent='Recupere seu acesso';
    document.querySelector('.login-card .text-muted').textContent='Informe seu e-mail autorizado para receber um link e definir uma nova senha.';
  }
})();
