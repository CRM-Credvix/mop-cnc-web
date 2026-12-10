/* PULSE: verified HUB session for demo presentation only. No commercial data or DB queries. */
(() => {
  'use strict';
  const gate = document.getElementById('pulseAccess');
  const main = document.getElementById('main');
  const message = document.getElementById('pulseAccessMessage');
  let revision=0;
  function deny(text){main.hidden=true;gate.hidden=false;gate.querySelector('h1').textContent='Acesso à homologação';message.textContent=text;}
  async function verify(){
    const id=++revision;
    try{
      const client=window.MOP_SUPABASE;
      if(!client)throw Error('missing client');
      const {data,error}=await client.auth.getUser();
      if(id!==revision)return;
      if(error||!data?.user){deny('Sessão não validada. Entre novamente no HUB.');return;}
      if(String(data.user.email||'').trim().toLowerCase()!=='crm@credvix.com'){
        deny('Homologação visual restrita ao administrador do HUB.');return;
      }
      gate.hidden=true;main.hidden=false;
      window.dispatchEvent(new Event('pulse:authorized'));
    }catch(_){if(id===revision)deny('Não foi possível verificar a sessão. Retorne ao HUB e tente novamente.');}
  }
  window.MOP_SUPABASE?.auth.onAuthStateChange?.((event)=>{
    if(event==='SIGNED_OUT'){revision++;deny('Sessão encerrada. Entre novamente no HUB.');}
    if(event==='USER_UPDATED')setTimeout(verify,0);
  });
  verify();
})();
