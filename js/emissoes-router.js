/* MOP-CNC Emissões: soft routing without changing business logic or APIs. */
(() => {
  'use strict';
  const PAGES = Object.freeze({
    'app.html': { key: 'app', script: 'mountApp' },
    'historico.html': { key: 'history', script: 'mountHistory' },
    'pedido.html': { key: 'history', script: 'mountDetail' }
  });
  const cache = new Map();
  const root = document.querySelector('.app-main');
  let activeController = null;
  let mountedController = null;
  let generation = 0;
  let authenticatedUser = null;
  let renderedUrl = new URL(location.href);
  let pendingSwap=false;

  function descriptor(url) {
    if (url.origin !== location.origin) return null;
    const file = url.pathname.split('/').pop().toLowerCase();
    return PAGES[file] || null;
  }
  function fileHref(url) { return url.pathname + url.search + url.hash; }
  function currentMain() { return root.querySelector('main.content'); }

  async function template(url, signal) {
    const key = url.pathname;
    if (cache.has(key)) return cache.get(key).cloneNode(true);
    const response = await fetch(`${url.pathname}?mopView=20261204-fluid2`, {
      credentials: 'same-origin', signal, cache: 'default', headers: { 'Accept': 'text/html' }
    });
    if (!response.ok) throw new Error('Falha ao buscar a tela: ' + response.status);
    const documentNew = new DOMParser().parseFromString(await response.text(), 'text/html');
    const main = documentNew.querySelector('main.content');
    if (!main) throw new Error('A página não contém main.content');
    cache.set(key, main);
    return main.cloneNode(true);
  }

  async function mount(url, signal) {
    const desc = descriptor(url);
    if (!desc) return;
    const initializer = window.MOP_EMISSOES?.[desc.script];
    if (typeof initializer !== 'function') throw new Error('Inicializador ausente: ' + desc.script);
    await initializer(authenticatedUser, { signal });
    if(signal.aborted||location.pathname!==url.pathname||location.search!==url.search||location.hash!==url.hash)return;
    const hash = url.hash.slice(1);
    if (hash && !document.documentElement.classList.contains('hub-route-changing')) document.getElementById(hash)?.scrollIntoView({ block: 'start',behavior:'instant' });
  }

  async function navigate(targetUrl, options = {}) {
    const url = new URL(targetUrl, location.href);
    if(options.push!==false&&currentMain()?.querySelector('#requestForm[aria-busy="true"]'))return;
    if (!descriptor(url)) { location.assign(url.href); return; }
    if (url.pathname === renderedUrl.pathname && url.search === renderedUrl.search) {
      if(pendingSwap){
        ++generation;activeController?.abort();activeController=null;pendingSwap=false;
        window.HUB_MOTION?.cancel(currentMain());currentMain()?.removeAttribute('aria-busy');
        document.documentElement.classList.remove('hub-route-changing');
      }
      if (options.push !== false && url.href!==location.href) history.pushState({ mopRoute: true }, '', fileHref(url));
      renderedUrl=url;
      document.title=(url.pathname.endsWith('/historico.html')?'Histórico de emissões':url.pathname.endsWith('/pedido.html')?'Detalhes do pedido':url.hash==='#nova-solicitacao'?'Nova solicitação':url.hash==='#ajuda'?'Ajuda':'Visão geral')+' | CREDVIX HUB';
      window.MOP_SHELL?.syncRoute();
      const section = url.hash ? document.getElementById(url.hash.slice(1)) : null;
      if (section) section.scrollIntoView({ block: 'start' });
      else scrollTo({top:0,left:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      return;
    }
    const turn = ++generation;
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    const existing = currentMain();
    let exitAnimation=null;
    pendingSwap=true;
    if (existing) existing.setAttribute('aria-busy', 'true');
    document.documentElement.classList.add('hub-route-changing');
    try {
      const incoming = await template(url, controller.signal);
      if (turn !== generation || controller.signal.aborted) return;
      exitAnimation=await window.HUB_MOTION?.leave(existing,controller.signal);
      if(turn!==generation||controller.signal.aborted)return;
      const swap = () => {
        mountedController?.abort();mountedController=controller;activeController=null;
        incoming.classList.add('hub-motion-managed');
        currentMain()?.replaceWith(incoming);
        exitAnimation?.cancel();
        renderedUrl=url;pendingSwap=false;
        if (options.push !== false) history.pushState({ mopRoute: true }, '', fileHref(url));
        document.title = (url.pathname.endsWith('/historico.html') ? 'Histórico de emissões' : url.pathname.endsWith('/pedido.html') ? 'Detalhes do pedido' : url.hash==='#nova-solicitacao'?'Nova solicitação':url.hash==='#ajuda'?'Ajuda':'Visão geral') + ' | CREDVIX HUB';
        window.MOP_SHELL?.syncRoute();
        const section=url.hash?incoming.querySelector('#'+CSS.escape(url.hash.slice(1))):null;
        if(section)section.scrollIntoView({block:'start',behavior:'instant'});
        else scrollTo({top:0,left:0,behavior:'instant'});
      };
      swap();
      window.HUB_MOTION?.enter(incoming);
      if (turn !== generation) return;
      incoming.removeAttribute('aria-busy');
      await mount(url, controller.signal);
    } catch (err) {
      if (err?.name === 'AbortError' || turn !== generation) return;
      /* Fail safe: regular navigation still executes each page's original logic. */
      location.assign(url.href);
    } finally {
      exitAnimation?.cancel();
      if (turn === generation) {
        pendingSwap=false;
        document.documentElement.classList.remove('hub-route-changing');
        activeController = null;
        currentMain()?.removeAttribute('aria-busy');
      }
    }
  }

  function interceptClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href, location.href);
    if (!descriptor(url)) return;
    event.preventDefault();
    void navigate(url.href, { push: true });
  }

  async function boot() {
    try {
      authenticatedUser = await window.MOP_DATA.requireUser();
      if (!authenticatedUser) return;
      window.MOP_SHELL?.setUser(authenticatedUser);
      document.addEventListener('click', interceptClick);
      window.addEventListener('popstate', () => void navigate(location.href, { push: false }));
      const url = new URL(location.href);
      const initialController=new AbortController();
      mountedController=initialController;
      await mount(url,initialController.signal);
    } catch (_) {
      window.MOP_DATA.showPageError('Não foi possível inicializar a tela. Recarregue a página.');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else void boot();
})();