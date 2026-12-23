/* CREDVIX shared shell v2026-10-23-02 — presentation only, not authorization. */
(() => {
  'use strict';
  const CACHE_KEY = 'mop-ui-verified-user-v1';
  const MAX_AGE = 8 * 60 * 60 * 1000;
  const ADMIN_EMAIL = 'crm@credvix.com';
  const RH_EMAIL = 'rh@credvix.com';
  const VERSION = 'v2026-12-14-operacional';
  const isRF=location.pathname.endsWith('/reconquista.html');
  let canRF=false;
  const isDna = /(?:^|\/)perfis-dna\.html$/i.test(location.pathname);
  const isCadastro = /(?:^|\/)cadastro-colaboradores\.html$/i.test(location.pathname);
  const routes = ['gestao', 'acompanhamento', 'auditoria'];
  const menu = Object.freeze([
    {id:'overview',label:'Visão geral',icon:'▦',href:'app.html#visao-geral'},
    {id:'app',label:'Nova solicitação',icon:'⌂',href:'app.html#nova-solicitacao'},
    {id:'history',label:'Histórico de emissões',icon:'◷',href:'historico.html'},
    {id:'help',label:'Ajuda',icon:'?',href:'app.html#ajuda'},
    {id:'cadastro',label:'Cadastro de colaboradores',icon:'+',href:'cadastro-colaboradores.html',admin:true},
    {id:'gestao',label:'Padronização DNA',icon:'◇',href:'perfis-dna.html#gestao',admin:true},
    {id:'esforco',label:'Inteligência de Esforço',icon:'▥',href:'esforco-live.html',admin:true}
  ]);

  const normalize = value => String(value||'').trim().toLowerCase();
  function accessRole(email) {
    const value=normalize(email);
    if(value===ADMIN_EMAIL)return 'admin';
    if(value===RH_EMAIL)return 'rh';
    return 'user';
  }
  function readCache() {
    try {
      const s = JSON.parse(sessionStorage.getItem(CACHE_KEY)||'null');
      if (!s || !s.email || Date.now()-s.when>=MAX_AGE || s.when>Date.now()) return null;
      return String(s.email);
    } catch (_) { return null; }
  }
  let cachedEmail = readCache();
  let displayEmail = cachedEmail;
  let verifiedEmail = null;
  const $ = selector => document.querySelector(selector);

  function route() {
    if (isRF) return 'reconquista';
    if (isCadastro) return 'cadastro';
    if (isDna) {
      const key=location.hash.slice(1).toLowerCase();
      return 'gestao'; // Acompanhamento e detalhes sao abas internas
    }
    const path=location.pathname.toLowerCase();
    if (path.endsWith('/historico.html')||path.endsWith('/pedido.html')) return 'history';
    return location.hash==='#ajuda'?'help':location.hash==='#nova-solicitacao'?'app':'overview';
  }

  function menuItem(item) {
    const sameDocument=isDna&&routes.includes(item.id);
    const tag=sameDocument?'button':'a';
    const attributes=sameDocument?`type="button" data-target="${item.id}"`:`href="${item.href}"`;
    const current=item.id===route();
    const label=item.label;
    return `<${tag} class="mop-nav__item${sameDocument?' dna-side-link':''}${current?' is-active':''}" data-mop-route="${item.id}" ${attributes} title="${label}" aria-label="${label}"${current?' aria-current="page"':''}>
      <span class="mop-nav__icon" aria-hidden="true">${item.icon}</span>
      <span class="mop-nav__label">${label}</span>
      ${item.id==='gestao'?'<span class="mop-nav__badge" aria-hidden="true">🔒</span>':''}
    </${tag}>`;
  }

  function renderSidebar() {
    const host=$('[data-mop-shell-sidebar]');
    if (!host) return;
    const role=accessRole(displayEmail);
    const emissionItems=role==='rh'?[]:menu.filter(item=>!item.admin);
    if(canRF) emissionItems.push({id:'reconquista',label:'Reconquista Fácil',icon:'⇩',href:'reconquista.html'});
    const adminItems=(role==='admin'||normalize(displayEmail)==='operacional@credvix.com')
      ? menu.filter(item=>item.admin)
      : role==='rh'
      ? menu.filter(item=>item.id==='cadastro')
      : ['gerencia@credvix.com','marielen@credvix.com','daiellysilva@credvix.com','mfernanda@credvix.com'].includes(normalize(displayEmail))
      ? menu.filter(item=>item.id==='esforco')
      : [];
    const homeHref=role==='rh'?'cadastro-colaboradores.html':'app.html#visao-geral';
    const product='<strong>CREDVIX HUB</strong><span>Plataforma Interna</span>';
    host.innerHTML=`
      <div class="mop-nav__backdrop" data-mop-nav-dismiss aria-hidden="true"></div>
      <div class="mop-nav__panel" id="mop-nav-panel">
        <a class="mop-nav__brand" href="${homeHref}" aria-label="CREDVIX — início"><span>CRED</span><strong>VIX</strong></a>
        <div class="mop-nav__product">${product}</div>
        ${emissionItems.length?`<nav class="mop-nav__links" aria-label="Emissões">${emissionItems.map(menuItem).join('')}</nav>`:''}
        <section class="mop-nav__admin" ${adminItems.length?'':'hidden'} aria-label="${role==='rh'?'RH':'Administração'}">
          <h2 class="mop-nav__section">${role==='rh'?'RH':'ADMINISTRAÇÃO'}</h2>
          <nav class="mop-nav__links" aria-label="${role==='rh'?'RH':'Administração'}">${adminItems.map(menuItem).join('')}</nav>
        </section>
        <div class="mop-nav__footer"><span class="mop-nav__status" aria-hidden="true"></span><span>~by: fraquinn.<small>${VERSION}</small></span></div>
      </div>`;
    host.querySelector('[data-mop-nav-dismiss]').addEventListener('click',closeDrawer);
    host.querySelectorAll('.mop-nav__item').forEach(link=>{
      link.addEventListener('click',()=>{if(window.matchMedia('(max-width: 639px)').matches)closeDrawer();});
    });
  }

  function renderTopbar() {
    const el=$('[data-mop-shell-topbar]');
    if (!el) return;
    el.innerHTML=`
      <div class="mop-topbar__leading">
        <button class="mop-nav__toggle" type="button" aria-controls="mop-nav-panel" aria-expanded="false" aria-label="Abrir menu" title="Abrir menu"><span aria-hidden="true">☰</span></button>
        <p class="breadcrumb" id="${isDna?'dnaBreadcrumb':'mopBreadcrumb'}"></p>
      </div>
      <div class="topbar-actions mop-topbar-actions">
        <div class="user-chip mop-user-chip" aria-live="polite">
          <span class="avatar" aria-hidden="true">CV</span>
          <div class="mop-identity"><strong id="userName"></strong><small id="mopUserSubtitle">Identidade em verificação</small></div>
        </div>
        <button class="button button--ghost button--sm" id="logoutButton" type="button">Sair</button>
      </div>`;
    const toggle=$('.mop-nav__toggle');
    toggle?.addEventListener('click',()=>document.body.classList.contains('mop-nav--open')?closeDrawer():openDrawer());
    setDisplayedUser(displayEmail);
    syncRoute();
  }

  function setDisplayedUser(email) {
    const node=$('#userName'),sub=$('#mopUserSubtitle');
    if (node) node.textContent=email||'Verificando acesso…';
    if (sub) sub.textContent=email
      ? (accessRole(email)==='admin'
          ? 'Administrador • acesso exclusivo'
          : accessRole(email)==='rh'
          ? 'RH • Consulta de colaboradores'
          : 'Usuário autenticado')
      : 'Identidade em verificação';
  }

  function syncRoute() {
    const current=route();
    document.querySelectorAll('.mop-nav__item').forEach(el=>{
      const active=el.dataset.mopRoute===current;
      el.classList.toggle('is-active',active);
      if(active)el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    });
    const crumb=$(`#${isDna?'dnaBreadcrumb':'mopBreadcrumb'}`);
    const active=$('.mop-nav__item[aria-current="page"] .mop-nav__label');
    if(crumb)crumb.textContent='Início › '+(active?.textContent||'Nova solicitação');
  }

  function openDrawer() {
    document.body.classList.add('mop-nav--open');
    const toggle=$('.mop-nav__toggle');
    if(toggle){toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-label','Fechar menu');}
    const first=$('.mop-nav__item[aria-current="page"]')||$('.mop-nav__item');
    first?.focus({preventScroll:true});
  }
  function closeDrawer() {
    const wasOpen=document.body.classList.contains('mop-nav--open');
    document.body.classList.remove('mop-nav--open');
    const toggle=$('.mop-nav__toggle');
    if(toggle){toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Abrir menu');}
    if(wasOpen)toggle?.focus({preventScroll:true});
  }

  function setUser(user) {
    const email=typeof user==='string'?user:user?.email;
    if(!email)return;
    canRF=false;
    if(window.MOP_SUPABASE?.from) {
      window.MOP_SUPABASE.from('rf_acessos').select('usuario').maybeSingle().then(({data,error})=>{
        if(!error && data && verifiedEmail===email){canRF=true;renderSidebar();}
      }).catch(()=>{});
    }
    verifiedEmail=email;displayEmail=email;cachedEmail=email;
    try{sessionStorage.setItem(CACHE_KEY,JSON.stringify({email,when:Date.now()}));}catch(_){}
    setDisplayedUser(email);
    renderSidebar();
    syncRoute();
    document.documentElement.classList.remove('mop-shell-loading');
    if(document.body.classList.contains('mop-nav--open'))closeDrawer();
  }
  function clearUser() {
    canRF=false;verifiedEmail=null;cachedEmail=null;displayEmail=null;
    try{sessionStorage.removeItem(CACHE_KEY);}catch(_){}
    closeDrawer();setDisplayedUser(null);renderSidebar();syncRoute();
  }

  function bootstrap() {
    renderSidebar();renderTopbar();syncRoute();
    if(cachedEmail)document.documentElement.classList.remove('mop-shell-loading');
    const logout=$('#logoutButton');
    if(logout){
      logout.addEventListener('click',clearUser,{capture:true});
      if(isDna||isCadastro||isRF)logout.addEventListener('click',async()=>{await window.MOP_SUPABASE.auth.signOut({scope:'local'});location.replace('index.html');});
    }
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&document.body.classList.contains('mop-nav--open')){event.preventDefault();closeDrawer();}
      if(event.key==='Tab'&&document.body.classList.contains('mop-nav--open')){
        const focusables=[...document.querySelectorAll('.mop-nav__panel a,.mop-nav__panel button')].filter(x=>!x.closest('[hidden]'));
        if(!focusables.length)return;
        const first=focusables[0],last=focusables[focusables.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    });
    window.matchMedia('(min-width: 640px)').addEventListener?.('change',closeDrawer);
    window.addEventListener('hashchange',()=>{syncRoute();closeDrawer();});
  }
  window.MOP_SHELL={VERSION,menu,route,syncRoute,setUser,clearUser,closeDrawer};
  if($('[data-mop-shell-sidebar]'))bootstrap();
  else if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootstrap,{once:true});
  else bootstrap();
})();
