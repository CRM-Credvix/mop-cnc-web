/* CREDVIX shared shell v2026-10-23-02 — presentation only, not authorization. */
(() => {
  'use strict';
  const CACHE_KEY = 'mop-ui-verified-user-v1';
  const MAX_AGE = 8 * 60 * 60 * 1000;
  const ADMIN_EMAIL = 'crm@credvix.com';
  const RH_EMAIL = 'rh@credvix.com';
  const VERSION = 'v2026-12-14-operacional';
  const isBI=location.pathname.endsWith('/comercial-bi.html');
  const isRF=location.pathname.endsWith('/reconquista.html');
  let canRF=false,commercial=false;
  const RF_CACHE_KEY='mop-ui-rf-menu-v1';
  let rfGeneration=0;
  let sidebarSignature=null;
  const isDna = /(?:^|\/)perfis-dna\.html$/i.test(location.pathname);
  const isCadastro = /(?:^|\/)cadastro-colaboradores\.html$/i.test(location.pathname);
  const routes = ['gestao', 'acompanhamento', 'auditoria'];
  const menu = Object.freeze([
    {id:'overview',label:'Visão geral',href:'app.html#visao-geral'},
    {id:'app',label:'Nova solicitação',href:'app.html#nova-solicitacao'},
    {id:'history',label:'Histórico de emissões',href:'historico.html'},
    {id:'help',label:'Ajuda',href:'app.html#ajuda'},
    {id:'cadastro',label:'Cadastro de colaboradores',href:'cadastro-colaboradores.html',admin:true},
    {id:'gestao',label:'Padronização DNA',href:'perfis-dna.html#gestao',admin:true},
    {id:'esforco',label:'Inteligência de Esforço',href:'esforco-live.html',admin:true}
  ]);

  const normalize = value => String(value||'').trim().toLowerCase();
  function accessRole(email) {
    const value=normalize(email);
    if(commercial)return 'commercial';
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
  function readRFMenu(email){
    try{const s=JSON.parse(sessionStorage.getItem(RF_CACHE_KEY)||'null');return !!(email&&s&&normalize(s.email)===normalize(email)&&s.allowed===true&&Date.now()-s.when>=0&&Date.now()-s.when<MAX_AGE);}catch{return false;}
  }
  canRF=readRFMenu(cachedEmail);
  let verifiedEmail = null;
  const $ = selector => document.querySelector(selector);

  function route() {
    if(isBI)return 'bi';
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

  const icons={
    overview:'layout-dashboard',app:'file-plus-2',history:'history',
    bi:'chart-no-axes-combined',esforco:'chart-no-axes-combined',reconquista:'folder-search-2',
    cadastro:'users-round',gestao:'sliders-horizontal',help:'circle-help'
  };
  function icon(name){
    return '<svg class="cv-icon" width="22" height="22" aria-hidden="true"><use href="icons.svg#'+name+'"/></svg>';
  }
  function menuItem(item) {
    const sameDocument=isDna&&routes.includes(item.id);
    const tag=sameDocument?'button':'a';
    const attributes=sameDocument?`type="button" data-target="${item.id}"`:`href="${item.href}"`;
    const current=item.id===route();
    const label=item.label;
    return `<${tag} class="mop-nav__item${sameDocument?' dna-side-link':''}${current?' is-active':''}" data-mop-route="${item.id}" ${attributes} title="${label}" aria-label="${label}"${current?' aria-current="page"':''}>
      <span class="mop-nav__icon" aria-hidden="true">${icon(icons[item.id])}</span>
      <span class="mop-nav__label">${label}</span>

    </${tag}>`;
  }

  function renderSidebar() {
    const host=$('[data-mop-shell-sidebar]');
    if (!host) return;
    const role=accessRole(displayEmail);
    const emissionItems=role==='rh'||commercial?[]:menu.filter(item=>!item.admin);
    if(canRF) emissionItems.push({id:'reconquista',label:'Reconquista Fácil',href:'reconquista.html'});
    const adminItems=commercial?menu.filter(item=>item.id==='esforco'):(role==='admin'||normalize(displayEmail)==='operacional@credvix.com')
      ? menu.filter(item=>item.admin)
      : role==='rh'
      ? menu.filter(item=>item.id==='cadastro')
      : ['gerencia@credvix.com','marielen@credvix.com','daiellysilva@credvix.com','mfernanda@credvix.com'].includes(normalize(displayEmail))
      ? menu.filter(item=>item.id==='esforco')
      : [];
    const homeHref=commercial?'esforco-live.html':role==='rh'?'cadastro-colaboradores.html':'app.html#visao-geral';
    if(role==='admin'&&!commercial)adminItems.push({id:'bi',label:'Desempenho comercial',href:'comercial-bi.html'});
    const visible=[...emissionItems,...adminItems];
    function group(title,ids){
      const items=ids.map(id=>visible.find(item=>item.id===id)).filter(Boolean);
      if(!items.length)return '';
      return `<nav class="mop-nav__links" aria-label="${title}">
        <h2 class="mop-nav__section">${title}</h2>${items.map(menuItem).join('')}</nav>`;
    }
    const signature=JSON.stringify([normalize(displayEmail),visible.map(item=>item.id)]);
    if(sidebarSignature===signature&&host.querySelector('.mop-nav__panel')){syncRoute();return;}
    sidebarSignature=signature;
    host.innerHTML=`
      <div class="mop-nav__backdrop" data-mop-nav-dismiss aria-hidden="true"></div>
      <div class="mop-nav__panel" id="mop-nav-panel">
        <a class="mop-nav__brand" href="${homeHref}" aria-label="CREDVIX HUB — início"><span>CRED</span><strong>VIX</strong><small>HUB</small></a>
        ${group('Principal',['overview','app','history'])}
        ${group('Comercial',['esforco','bi','reconquista'])}
        ${group('Pessoas',['cadastro','gestao'])}
        <div class="nav-end">${group('Suporte',['help'])}</div>
        <button type="button" class="rail-toggle" aria-controls="mop-nav-panel">
          ${icon('panel-left-close')}
          <span class="mop-nav__label">Recolher menu</span>
        </button>
      </div>`;
    const toggle=host.querySelector('.rail-toggle');
    function compact(value){
      document.documentElement.classList.toggle('compact-nav',value);
      toggle.setAttribute('aria-expanded',String(!value));
      toggle.title=value?'Expandir menu':'Recolher menu';
      toggle.setAttribute('aria-label',toggle.title);
    }
    let saved=false;
    try{saved=localStorage.getItem('hub.compact')==='1';}catch{}
    compact(saved);
    toggle.onclick=()=>{
      saved=!saved;
      compact(saved);
      try{localStorage.setItem('hub.compact',saved?'1':'0');}catch{}
    };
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
        <button class="mop-nav__toggle" type="button" aria-controls="mop-nav-panel" aria-expanded="false" aria-label="Abrir menu" title="Abrir menu">${icon('menu')}</button>
        <p class="breadcrumb" id="${isDna?'dnaBreadcrumb':'mopBreadcrumb'}"></p>
      </div>
      <div class="topbar-actions mop-topbar-actions">
        <div class="user-chip mop-user-chip" aria-live="polite">
          <span class="avatar" aria-hidden="true">CV</span>
          <div class="mop-identity"><strong id="userName"></strong><small id="mopUserSubtitle">Identidade em verificação</small></div>
        </div>
        <button class="button button--ghost button--sm" id="logoutButton" type="button">${icon('log-out')} Sair</button>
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
    document.documentElement.dataset.hubView=current;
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
    commercial=user?.app_metadata?.hub_scope==='commercial_read';
    const generation=++rfGeneration;
    if(normalize(displayEmail)!==normalize(email))canRF=readRFMenu(email);
    if(window.MOP_SUPABASE?.from) {
      window.MOP_SUPABASE.from('rf_acessos').select('usuario').maybeSingle().then(({data,error})=>{
        if(generation!==rfGeneration||verifiedEmail!==email)return;
        if(error)return;
        canRF=!!data;
        try{sessionStorage.setItem(RF_CACHE_KEY,JSON.stringify({email,allowed:canRF,when:Date.now()}));}catch{}
        renderSidebar();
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
    ++rfGeneration;
    try{sessionStorage.removeItem(RF_CACHE_KEY);}catch{}
    commercial=false;canRF=false;verifiedEmail=null;cachedEmail=null;displayEmail=null;
    try{sessionStorage.removeItem(CACHE_KEY);}catch(_){}
    closeDrawer();setDisplayedUser(null);renderSidebar();syncRoute();
  }

  function bootstrap() {
    renderSidebar();renderTopbar();syncRoute();
    if(cachedEmail){
      document.documentElement.classList.remove('mop-shell-loading');
      const gated=$('[data-fluid-gate]');
      if(gated && gated.querySelector('main.content[hidden]'))gated.hidden=false;
    }
    // Warm only static HTML on explicit navigation intent; never fetch private data.
    const warmed=new Set();
    function warm(event){
      const link=event.target.closest?.('a[data-mop-route]');
      if(!link||!['cadastro','gestao','reconquista','esforco'].includes(link.dataset.mopRoute))return;
      if(navigator.connection?.saveData)return;
      const url=new URL(link.href,location.href);url.hash='';
      if(url.origin!==location.origin||url.pathname===location.pathname||warmed.has(url.href))return;
      warmed.add(url.href);
      const hint=document.createElement('link');hint.rel='prefetch';hint.href=url.href;hint.as='document';document.head.append(hint);
    }
    document.addEventListener('pointerover',warm,{passive:true});
    document.addEventListener('focusin',warm);
    const logout=$('#logoutButton');
    if(logout){
      logout.addEventListener('click',clearUser,{capture:true});
      if(isDna||isCadastro||isRF||isBI)logout.addEventListener('click',async()=>{await window.MOP_SUPABASE.auth.signOut({scope:'local'});location.replace('index.html');});
    }
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&document.body.classList.contains('mop-nav--open')){event.preventDefault();closeDrawer();}
      if(event.key==='Tab'&&document.body.classList.contains('mop-nav--open')){
        const focusables=[...document.querySelectorAll('.mop-nav__panel a,.mop-nav__panel button')].filter(x=>x.getClientRects().length>0);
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
