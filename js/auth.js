(function(){
  const form=document.getElementById('loginForm');
  const email=document.getElementById('loginUser');
  const pass=document.getElementById('loginPass');
  const error=document.getElementById('loginError');
  const button=form?.querySelector('button[type="submit"]');
  const toggle=document.getElementById('togglePass');
  const RH_EMAIL='rh@credvix.com';
  const voltarRF=new URLSearchParams(location.search).get('destino')==='reconquista';
  if(voltarRF){
    const hint=document.createElement('p');
    hint.textContent='Entre com sua conta autorizada para continuar no Reconquista Fácil.';
    form.before(hint);
  }
  const messages={
    'sem-loja':'Seu e-mail não possui loja liberada. Solicite o vínculo ao administrador.',
    erro:'Não foi possível validar seu acesso. Tente novamente.'
  };

  toggle?.addEventListener('click',()=>{const show=pass.type==='password';pass.type=show?'text':'password';toggle.textContent=show?'Ocultar':'Mostrar';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha');});

  function showError(message){error.className='field-error';error.textContent=message;error.hidden=false;}
  async function enter(){
    const {data:userData,error:userError}=await window.MOP_SUPABASE.auth.getUser();
    if(userError||!userData?.user){showError(messages.erro);return false;}
    if(userData.user?.app_metadata?.hub_scope==='commercial_read'){
      location.replace(voltarRF?'reconquista.html':'esforco-live.html');
      return true;
    }
    if(String(userData.user.email||'').trim().toLowerCase()===RH_EMAIL){
      location.replace('cadastro-colaboradores.html');
      return true;
    }
    const {data,error:accessError}=await window.MOP_SUPABASE
      .from('franquias_mop').select('codigo').limit(1);
    if(accessError){showError(messages.erro);return false;}
    if(!data?.length){
      await window.MOP_SUPABASE.auth.signOut({scope:'local'});
      showError(messages['sem-loja']);
      return false;
    }
    location.replace(voltarRF?'reconquista.html':'app.html#visao-geral');
    return true;
  }

  (async()=>{
    const params=new URLSearchParams(location.search);
    if(params.get('senha')==='definida'){
      error.className='inline-alert success';
      error.textContent='Senha definida. Entre com seu e-mail e a nova senha. Seu acesso precisa estar liberado pelo administrador.';
      error.hidden=false;
      return;
    }
    const reason=params.get('acesso');
    if(messages[reason]){showError(messages[reason]);return;}
    try{
      const {data}=await window.MOP_SUPABASE.auth.getUser();
      if(data.user)await enter();
    }catch(e){showError(messages.erro);}
  })();

  form?.addEventListener('submit',async(e)=>{
    e.preventDefault();
    if(button.disabled)return;
    error.hidden=true;
    if(!email.validity.valid||!pass.value){showError('Informe um e-mail válido e sua senha.');(!email.validity.valid?email:pass).focus();return;}
    button.disabled=true;
    form.setAttribute('aria-busy','true');
    button.textContent='Entrando...';
    try{
      const {error:signInError}=await window.MOP_SUPABASE.auth.signInWithPassword({
        email:email.value.trim(),password:pass.value
      });
      if(signInError){showError('E-mail ou senha inválidos.');return;}
      await enter();
    }catch(e){showError(messages.erro);}
    finally{
      button.disabled=false;
      form.removeAttribute('aria-busy');
      button.innerHTML='Entrar <span aria-hidden="true"><svg width="17" height="17" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#arrow-right"/></svg></span>';
    }
  });
})();
