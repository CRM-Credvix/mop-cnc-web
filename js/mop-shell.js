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

  const paths={
    overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    app:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    history:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/><path d="M12 7v5l3 2"/>',
    help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
    cadastro:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m-3-3h6"/>',
    gestao:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>'
  ,
    esforco:'<path d="M3 3v18h18M8 16v-4m5 4V5m5 11V9"/>',
    reconquista:'<path d="M3 11a9 9 0 1 1 3 8M3 4v7h7m-1 2 3 3 5-6"/>'
  };
  function menuItem(item) {
    const sameDocument=isDna&&routes.includes(item.id);
    const tag=sameDocument?'button':'a';
    const attributes=sameDocument?`type="button" data-target="${item.id}"`:`href="${item.href}"`;
    const current=item.id===route();
    const label=item.label;
    return `<${tag} class="mop-nav__item${sameDocument?' dna-side-link':''}${current?' is-active':''}" data-mop-route="${item.id}" ${attributes} title="${label}" aria-label="${label}"${current?' aria-current="page"':''}>
      <span class="mop-nav__icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[item.id]}</svg></span>
      <span class="mop-nav__label">${label}</span>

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
    const visible=[...emissionItems,...adminItems];
    function group(title,ids){
      const items=ids.map(id=>visible.find(item=>item.id===id)).filter(Boolean);
      if(!items.length)return '';
      return `<nav class="mop-nav__links" aria-label="${title}">
        <h2 class="mop-nav__section">${title}</h2>${items.map(menuItem).join('')}</nav>`;
    }
    host.innerHTML=`
      <div class="mop-nav__backdrop" data-mop-nav-dismiss aria-hidden="true"></div>
      <div class="mop-nav__panel" id="mop-nav-panel">
        <a class="mop-nav__brand" href="${homeHref}" aria-label="CREDVIX HUB — início"><span>CRED</span><strong>VIX</strong><small>HUB</small></a>
        ${group('Início',['overview'])}
        ${group('Emissões',['app','history'])}
        ${group('Comercial',['esforco','reconquista'])}
        ${group('Pessoas',['cadastro','gestao'])}
        ${group('Suporte',['help'])}
        <button type="button" class="rail-toggle" aria-controls="mop-nav-panel">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m14 6-6 6 6 6M4 4v16"/></svg>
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
