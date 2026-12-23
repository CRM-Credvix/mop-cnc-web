window.MOP_EMISSOES = window.MOP_EMISSOES || {};
window.MOP_EMISSOES.mountApp = async function(user,{signal}={}){
  const D=window.MOP_DATA;
  if(!user)return;
  const routeRoot=document.querySelector('.app-main main.content');

  const hour=new Date().getHours();
  routeRoot.querySelector('#hub-overview-title').textContent=hour<12?'Bom dia!':hour<18?'Boa tarde!':'Boa noite!';
  const search=document.getElementById('franchiseSearch');
  const code=document.getElementById('franchiseCode');
  const options=document.getElementById('franchiseOptions');
  const whatsapp=document.getElementById('whatsapp');
  const form=document.getElementById('requestForm');
  const BULK_CODE='__TODAS_AS_LOJAS__';
  const BULK_EMAILS=new Set(['crm@credvix.com','gerencia@credvix.com']);
  let restoringFocus=false;
  const canBulk=BULK_EMAILS.has(String(user.email||'').trim().toLowerCase());
  routeRoot.querySelectorAll('[data-hub-admin]').forEach(el=>{el.hidden=!['crm@credvix.com','operacional@credvix.com'].includes(String(user.email||'').trim().toLowerCase());});

  function normalize(v){return v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
  function renderOptions(){
    const q=normalize(search.value.trim());
    const list=D.FRANCHISES.filter(f=>!q||normalize(f.codigo+' '+f.nome).includes(q)).slice(0,10);
    const bulkText='todas as lojas retirar todas as lojas';
    const bulk=canBulk&&(!q||normalize(bulkText).includes(q))
      ? `<button type="button" class="combo-option" role="option" data-code="${BULK_CODE}"><strong>TODAS</strong><span>Todas as lojas autorizadas (${D.FRANCHISES.length})</span></button>`
      : '';
    const lojas=list.map(f=>`<button type="button" class="combo-option" role="option" data-code="${D.escapeHtml(f.codigo)}"><strong>${D.escapeHtml(f.codigo)}</strong><span>${D.escapeHtml(f.nome)}</span></button>`).join('');
    options.innerHTML=bulk+lojas||'<div class="empty-state">Nenhuma franquia encontrada.</div>';
    options.hidden=false;
    search.setAttribute('aria-expanded','true');
  }

  search.addEventListener('focus',()=>{if(!restoringFocus)renderOptions();});
  function closeOptions(restore=false){options.hidden=true;search.setAttribute('aria-expanded','false');if(restore){restoringFocus=true;search.focus();restoringFocus=false;}}
  search.addEventListener('input',()=>{code.value='';renderOptions();});
  options.addEventListener('click',(e)=>{
    const btn=e.target.closest('[data-code]');
    if(!btn)return;
    const restore=options.contains(document.activeElement);
    if(canBulk&&btn.dataset.code===BULK_CODE){
      code.value=BULK_CODE;
      search.value=`TODAS AS LOJAS — ${D.FRANCHISES.length} autorizadas`;
      closeOptions(restore);search.removeAttribute('aria-invalid');document.getElementById('franchiseError').hidden=true;
      return;
    }
    const f=D.FRANCHISES.find(x=>x.codigo===btn.dataset.code);
    if(!f)return;
    code.value=f.codigo;
    search.value=`${f.codigo} — ${f.nome}`;
    closeOptions(restore);search.removeAttribute('aria-invalid');document.getElementById('franchiseError').hidden=true;
  });
  routeRoot.addEventListener('click',(e)=>{if(!e.target.closest('#franchiseCombobox')){options.hidden=true;search.setAttribute('aria-expanded','false');}});
  search.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){e.preventDefault();if(options.hidden)renderOptions();options.querySelector('button')?.focus();}
    if(e.key==='Escape'){options.hidden=true;search.setAttribute('aria-expanded','false');}
  });
  options.addEventListener('keydown',e=>{
    const items=[...options.querySelectorAll('button')];const i=items.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}
    if(e.key==='Escape'){e.preventDefault();closeOptions(true);}
  });
  routeRoot.querySelector('#franchiseCombobox').addEventListener('focusout',e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))closeOptions();});
  whatsapp.addEventListener('input',()=>{
    whatsapp.value=whatsapp.value.replace(/[^\d+()\s-]/g,'').slice(0,24);
  });

  function normalizeWhats(v){
    const digits=String(v||'').replace(/\D/g,'');
    if(/^\d{10,11}$/.test(digits))return '55'+digits;
    if(/^55\d{10,11}$/.test(digits))return digits;
    return null;
  }

  function validWhats(v){return !!normalizeWhats(v);}

  form.addEventListener('submit',async(e)=>{
    e.preventDefault();
    const isBulk=canBulk&&code.value===BULK_CODE;
    const f=isBulk?null:D.FRANCHISES.find(x=>x.codigo===code.value);
    const fErr=document.getElementById('franchiseError');
    const wErr=document.getElementById('whatsappError');
    const feedback=document.getElementById('requestFeedback');
    const submit=form.querySelector('button[type="submit"]');

    if(submit.disabled)return;
    const whatsappNormalizado=normalizeWhats(whatsapp.value);
    fErr.hidden=isBulk||!!f;
    wErr.hidden=!!whatsappNormalizado;
    search.setAttribute('aria-invalid',String(!isBulk&&!f));
    whatsapp.setAttribute('aria-invalid',String(!whatsappNormalizado));
    if((!isBulk&&!f)||!whatsappNormalizado){(!isBulk&&!f?search:whatsapp).focus();return;}
    if(isBulk&&!window.confirm(`Criar uma solicitação para cada uma das ${D.FRANCHISES.length} lojas autorizadas e enviar todas para este WhatsApp?`))return;
    submit.disabled=true;
    const originalLabel=submit.innerHTML;submit.textContent='Solicitando…';form.setAttribute('aria-busy','true');

    try{
      let data,error;
      if(isBulk){
        ({data,error}=await window.MOP_SUPABASE.rpc('criar_pedidos_todas_lojas_mop',{p_whatsapp:whatsappNormalizado}));
      }else{
        ({data,error}=await window.MOP_SUPABASE
          .from('pedidos_mop')
          .insert({user_id:user.id,franquia_codigo:f.codigo,franquia_nome:f.nome,whatsapp:whatsappNormalizado})
          .select('id,numero_usuario,status').single());
      }
      if(error){
        feedback.className='inline-alert error';
        feedback.textContent=error.code==='23505'
          ? 'Já existe uma emissão desta franquia em andamento. Aguarde a conclusão do pedido atual.'
          : error.code==='42501'
          ? 'Acesso negado para esta loja. Atualize a página ou procure o administrador.'
          : error.message?.includes('RATE_LIMIT_MOP')
          ? 'Aguarde 60 segundos entre solicitações.'
          : 'Não foi possível criar a solicitação. Tente novamente.';
        feedback.hidden=false;
        return;
      }
      feedback.className='inline-alert success';
      if(isBulk){
        const criados=Number(data?.criados||0);
        const ignorados=Number(data?.ignorados||0);
        feedback.innerHTML=`<strong>${D.escapeHtml(criados)}</strong> solicitações criadas para as lojas autorizadas.${ignorados? ` <strong>${D.escapeHtml(ignorados)}</strong> loja(s) já estavam em processamento e foram ignoradas.` : ''}`;
      }else{
        feedback.innerHTML=`Pedido <strong>#${D.escapeHtml(data.numero_usuario)}</strong> criado com sucesso. Status inicial: <strong>Na fila</strong>.`;
      }
      feedback.hidden=false;
      form.reset();
      code.value='';
      closeOptions();search.removeAttribute('aria-invalid');whatsapp.removeAttribute('aria-invalid');
      if(routeRoot.isConnected&&!signal?.aborted)await render();
    }catch(error){
      feedback.className='inline-alert error';
      feedback.textContent='Falha de conexão. Consulte o histórico antes de reenviar.';
      feedback.hidden=false;
    }finally{submit.disabled=false;submit.innerHTML=originalLabel;form.removeAttribute('aria-busy');}
  });

  async function render(){
    let query=window.MOP_SUPABASE.from('pedidos_mop').select(D.PEDIDO_FIELDS).order('criado_em',{ascending:false}).limit(50);
    if(signal)query=query.abortSignal(signal);
    const {data,error}=await query;
    if(!routeRoot.isConnected||signal?.aborted)return;
    const list=data||[];
    if(error){D.showPageError('Não foi possível carregar os pedidos.');routeRoot.querySelector('#hubChartText').textContent='Resumo indisponível.';return;}
    const counts={na_fila:0,emitindo:0,enviado:0,erro:0};
    list.forEach(x=>counts[x.status]=(counts[x.status]||0)+1);
    document.getElementById('metricQueue').textContent=counts.na_fila;
    document.getElementById('metricProcessing').textContent=counts.emitindo;
    document.getElementById('metricSent').textContent=counts.enviado;
    document.getElementById('metricError').textContent=counts.erro;
    const chart=routeRoot.querySelector('#hubChart');const chartText=routeRoot.querySelector('#hubChartText');
    chart.replaceChildren();
    const total=Object.values(counts).reduce((a,b)=>a+b,0);
    chartText.textContent=total?'Participação no total de pedidos':'Você ainda não tem pedidos.';
    routeRoot.querySelector('#sampleSize').textContent=total;
    const segments=[];
    let offset=0;
    const categories=[
      ['na_fila','Na fila','var(--hub-info)'],
      ['emitindo','Emitindo','var(--hub-warning)'],
      ['enviado','Enviado','var(--hub-success)'],
      ['erro','Erro','var(--hub-error)']
    ];
    for(const [status,label,color] of categories){
      const percent=total?100*counts[status]/total:0;
      if(percent)segments.push(color+' '+offset+'% '+(offset+percent)+'%');
      offset+=percent;
      const row=document.createElement('span');
      row.style.setProperty('--share',percent+'%');
      row.style.setProperty('--series',color);
      const value=document.createElement('b');
      value.textContent=percent.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
      row.append(label,document.createElement('i'),value);
      chart.append(row);
    }
    if(offset<100)segments.push('var(--hub-border) '+offset+'% 100%');
    routeRoot.querySelector('.ring').style.background='conic-gradient('+segments.join(',')+')';
    const recent=list.slice(0,6);
    document.getElementById('recentEmpty').hidden=recent.length>0;
    document.getElementById('recentTableBody').innerHTML=recent.map(x=>`
      <tr>
        <td><strong>#${D.escapeHtml(D.pedidoNumero(x))}</strong></td>
        <td>${D.formatDate(x.criado_em)}</td>
        <td><strong>${D.escapeHtml(x.franquia_codigo)}</strong><br><small>${D.escapeHtml(x.franquia_nome)}</small></td>
        <td>${D.escapeHtml(x.whatsapp)}</td>
        <td>${D.statusBadge(x.status)}</td>
        <td><div class="table-actions"><a class="table-action" href="pedido.html?id=${encodeURIComponent(x.id)}" title="Ver detalhes" aria-label="Ver detalhes do pedido">↗</a></div></td>
      </tr>`).join('');
  }
  const tbody=routeRoot.querySelector('#recentTableBody');
  tbody.setAttribute('aria-busy','true');
  tbody.innerHTML='<tr><td colspan="6"><span class="hub-skeleton" aria-hidden="true"></span><span class="hub-sr">Carregando pedidos</span></td></tr>'.repeat(3);
  try{await render();}catch(error){if(routeRoot.isConnected&&!signal?.aborted){D.showPageError('Falha de conexão ao carregar os pedidos.');routeRoot.querySelector('#hubChartText').textContent='Resumo indisponível.';}}finally{tbody.removeAttribute('aria-busy');if(tbody.querySelector('.hub-skeleton'))tbody.replaceChildren();}
};
