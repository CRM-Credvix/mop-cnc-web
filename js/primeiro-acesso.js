(function(){
  const form=document.getElementById('firstAccessForm');
  const email=document.getElementById('firstEmail');
  const feedback=document.getElementById('firstFeedback');
  const button=form.querySelector('button[type="submit"]');
  const RH_EMAIL='rh@credvix.com';
  const prefill=new URLSearchParams(location.search).get('email');
  if(prefill) email.value=prefill;

  form.addEventListener('submit',async(e)=>{
    e.preventDefault();
    if(button.disabled)return;
    feedback.hidden=true;
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    button.textContent='Enviando...';
    const value=email.value.trim().toLowerCase();
    try{
      const redirectTo=new URL('senha.html',location.href).href.split('?')[0].split('#')[0];
      const {error}=await window.MOP_SUPABASE.auth.signInWithOtp({
        email:value,
        options:{shouldCreateUser:value===RH_EMAIL,emailRedirectTo:redirectTo}
      });
      if(error) throw error;
      feedback.className='inline-alert success';
      feedback.textContent='Se o e-mail estiver autorizado, o link para definir sua senha foi enviado. Verifique a caixa de entrada e o spam.';
      feedback.hidden=false;
      form.reset();
    }catch(error){
      feedback.className='inline-alert error';
      feedback.textContent='Não foi possível solicitar o link agora. Aguarde um momento e tente novamente.';
      feedback.hidden=false;
    }finally{
      button.disabled=false;
      button.removeAttribute('aria-busy');
      button.innerHTML='Enviar link <span aria-hidden="true"><svg width="17" height="17" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#arrow-right"/></svg></span>';
    }
  });
})();