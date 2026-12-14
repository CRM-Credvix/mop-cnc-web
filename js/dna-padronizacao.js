/* CREDVIX DNA | unica fila de padronizacao, vinculada aos 4 modelos.
 * CPF completo nunca e exibido na listagem, nem guardado em localStorage.
 * Nenhuma tarefa pode ser criada enquanto o banco mantiver o modelo inativo.
 * O motor Windows compara antes, grava no maximo uma vez e valida em nova sessao.
 */
(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const client=window.MOP_SUPABASE;
  const shell=$('dnaShell');
  if(!client||!shell||!$('dnaSubmit')){
    return;
  }
  document.documentElement.dataset.dnaRequestScript='loaded';
  const labels=Object.freeze({
    CONSULTOR_1:'Consultor 1',CONSULTOR_2:'Consultor 2',
    SUPERVISOR_1:'Supervisor 1',SUPERVISOR_2:'Supervisor 2'
  });
  const modeLabels=Object.freeze({completa:'Padronização completa',somente_adicionar:'Somente adicionar'});
  const states=Object.freeze({
    aguardando_worker:'Aguardando robô',
    em_execucao:'Em execução',
    ja_conforme:'Já conforme — sem gravar',
    confirmado:'Confirmado após nova sessão',
    bloqueado:'Bloqueado com segurança',
    falha_sem_gravar:'Falha sem gravar',
    revisao:'Revisão obrigatória — não repetir',
    falha_estado_desconhecido:'Estado incerto — não repetir'
    });
  const pending=new Set(['aguardando_worker','em_execucao']);
  const complete=new Set(['ja_conforme','confirmado']);
  const review=new Set(['revisao','falha_estado_desconhecido','bloqueado','falha_sem_gravar']);
  let active=new Set(), ready=false, sending=false, loading=false, retriesDigest='',retryKey='';
  let modeAddEnabled=false;
  const reauthorizing=new Set();
  let cachedLotes=[],cachedItems=[];
  let selectedDetailId=null;
  const selected=()=>document.querySelector('input[name="dnaProfile"]:checked')?.value||'';
  const selectedMode=()=>document.querySelector('input[name="dnaMode"]:checked')?.value||'completa';
  const fmtDate=s=>s?new Date(s).toLocaleString('pt-BR'):'—';
  const safeText=(node,v)=>{node.textContent=String(v??'—');};
  function message(content,bad=false){
    safeText($('dnaSubmitInfo'),content);
    $('dnaSubmitInfo').classList.toggle('dna-padronizacao-error',bad);
  }
  function cpfValid(cpf){
    if(!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf))return false;
    for(let count=9;count<=10;count++){
      let sum=0;
      for(let i=0;i<count;i++)sum+=Number(cpf[i])*(count+1-i);
      if(Number(cpf[count])!==((sum*10)%11)%10)return false;
    }
    return true;
  }
  function parseRows(){
    const raw=$('dnaNames').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(raw.length<1||raw.length>50)throw Error('Informe entre 1 e 50 colaboradores.');
    const seen=new Set();
    return raw.map((line,i)=>{
      const parts=line.split(';').map(x=>x.trim());
      if(parts.length!==2)throw Error('Linha '+(i+1)+': use CPF; Nome completo.');
      const cpf=parts[0].replace(/\D/g,'');
      const nome=parts[1].replace(/\s+/g,' ');
      if(!cpfValid(cpf))throw Error('CPF inválido na linha '+(i+1)+'.');
      if(nome.length<5||nome.length>140||!nome.includes(' '))
        throw Error('Nome completo inválido na linha '+(i+1)+'.');
      if(seen.has(cpf))throw Error('CPF repetido na lista. Cada colaborador pode aparecer uma única vez por solicitação.');
      seen.add(cpf);
      return {cpf,nome};
    });
  }
  function informError(err){
    const box=$('dnaInputError');
    box.hidden=false;
    safeText(box,err?.message||'Verifique os dados dos colaboradores.');
    $('dnaNames').setAttribute('aria-invalid','true');
  }
  function available(){
    const code=selected();
    // O CPF e nome devem permanecer visiveis para TODOS os modelos, inclusive Consultor 2.
    $('dnaUserEntry').hidden=false;
    const authorized=ready&&active.has(code);
    let valid=false;
    try{valid=parseRows().length===1;}catch(_){valid=false;}
    $('dnaSubmit').disabled=sending||!authorized||!valid||(selectedMode()==='somente_adicionar'&&!modeAddEnabled);
    safeText($('summaryWebStatus'),authorized?'Modelo habilitado':'Aguardando liberação');
    safeText($('dnaExecutionBadge'),authorized?'🛡 Padronização autorizada':'🛡 Execução web em homologação');
    const explanation='Modalidade: '+(modeLabels[selectedMode()]||'não identificada')+'. Informe CPF e nome completo do colaborador que deseja padronizar. '+
      'O robô verificará a identidade, comparará as 224 permissões e só gravará se encontrar divergências. '+
      'A seleção de um colaborador não substitui a autorização de execução do modelo.';
    safeText($('dnaFlowNote'),explanation);
    const label=authorized
      ?valid?'Pronto para solicitar padronização deste colaborador.':'Informe um CPF e nome completos válidos.'
      :'Informe o colaborador desejado. A execução desse modelo ainda aguarda habilitação para novos colaboradores.';
    safeText($('dnaModelAvailability'),label);
  }
  function selectedChanged(){
    available();
  }
  async function loadCapabilities(){
    modeAddEnabled=false;
    const add=document.querySelector('input[name="dnaMode"][value="somente_adicionar"]');
    if(add)add.disabled=true;
    try{
      const {data,error}=await client.from('dna_web_funcionalidades')
        .select('chave,ativo').eq('chave','somente_adicionar').maybeSingle();
      if(error)throw error;
      modeAddEnabled=data?.ativo===true;
    }catch(_){modeAddEnabled=false;}
    if(add)add.disabled=!modeAddEnabled;
    if(!modeAddEnabled&&selectedMode()==='somente_adicionar'){
      const complete=document.querySelector('input[name="dnaMode"][value="completa"]');
      if(complete)complete.checked=true;
    }
    const info=$('dnaModeAvailability');
    if(info)safeText(info,modeAddEnabled
      ?'As duas modalidades estão liberadas. A modalidade escolhida será registrada e verificada pelo robô.'
      :'Somente adicionar aguarda a ativação de agente compatível. A padronização completa permanece disponível.');
    available();
  }
  async function loadModels(){
    ready=false;available();
    try{
      const {data,error}=await client.from('dna_web_modelos').select('codigo,ativo');
      if(error)throw error;
      active=new Set((data||[]).filter(model=>model.ativo===true).map(model=>model.codigo));
      ready=true;
      available();
    }catch(_){
      ready=false;active.clear();available();
      message('Não foi possível consultar a habilitação dos modelos no Supabase. Nenhuma solicitação será enviada.',true);
    }
  }
  function situation(item){
    const code=String(item.resultado?.resultado||'');
    if(code==='BLOQUEADO_LIMITE_SUPERVISOR_LOJA_NAO_VERIFICADO')return 'Bloqueado antes de salvar: robô não verificou o limite de supervisor por loja';
    if(code==='DNA_LIMITE_SUPERVISOR_LOJA')return 'DNA recusou: limite de 1 supervisor por loja atingido — sem nova gravação';
    if(code==='DNA_REGRA_NEGOCIO_RECUSADA')return 'DNA recusou a alteração — consulte o relatório da execução';
    return states[item.estado]||item.estado||'Estado inválido';
  }
  function podeReautorizar(item){
    if(shell.dataset.readOnly==='true')return false;
    return item.estado==='revisao' && item.iniciado_em===null &&
      item.resultado?.motivo==='autorizacao_expirada_sem_execucao';
  }
  async function reautorizar(item,botao){
    if(shell.dataset.readOnly==='true')return;
    if(!podeReautorizar(item)||reauthorizing.has(item.id))return;
    if(!window.confirm('Reautorizar esta solicitação expirada que não chegou a ser executada? O pedido original voltará para a fila e será consultado pelo robô.'))return;
    reauthorizing.add(item.id);botao.disabled=true;
    const info=$('dnaReauthFeedback');
    if(info)safeText(info,'Conferindo reautorização no Supabase...');
    try{
      const {data,error}=await client.rpc('dna_web_reautorizar_nao_iniciada',{p_item:item.id});
      if(error){
        const code=String(error.code||'');
        throw Error(code==='42501'?'Acesso não autorizado.':'Não foi possível confirmar a reautorização. Atualize a fila antes de tentar novamente.');
      }
      if(data!==true)throw Error('Solicitação não elegível ou já modificada. Atualize a fila.');
      if(info)safeText(info,'Solicitação reautorizada e devolvida à fila. O agente fará a leitura do DNA antes de qualquer gravação.');
    }catch(err){
      if(info)safeText(info,err?.message||'Falha na reautorização. Nenhuma repetição confirmada.');
    }finally{
      reauthorizing.delete(item.id);botao.disabled=false;await loadQueue();
    }
  }
  function showDetails(item){
    selectedDetailId=item.id;
    updateSelectedDetail();
    document.querySelector('[data-dna-tab="auditoria"]')?.click();
  }
  function updateSelectedDetail(){
    const area=$('dnaSelectedDetail'),hint=$('dnaSelectedDetailHint');
    if(!area||!hint)return;
    const item=cachedItems.find(x=>x.id===selectedDetailId);
    const lote=item?cachedLotes.find(x=>x.id===item.lote_id):null;
    if(!item||!lote){area.hidden=true;hint.hidden=false;hint.textContent='Selecione “Ver detalhes” no Acompanhamento para consultar um colaborador.';return;}
    area.hidden=false;hint.hidden=true;
    safeText($('dnaDetailName'),item.nome);
    safeText($('dnaDetailModel'),labels[lote.modelo]||'Não identificado');
    safeText($('dnaDetailCpf'),'•••'+item.cpf_final4);
    safeText($('dnaDetailMode'),modeLabels[lote.modalidade]||'Não identificado');
    safeText($('dnaDetailState'),situation(item));
    safeText($('dnaDetailUpdated'),fmtDate(item.atualizado_em));
    const d=item.resultado?.diferencas_depois;
    safeText($('dnaDetailDiff'),Number.isInteger(d)?String(d):'Não disponível');
    const saved=item.resultado?.gravacao_acionada;
    safeText($('dnaDetailSaved'),typeof saved==='boolean'?(saved?'Sim':'Não'):'Não informado');
  }
  function cell(row,value){
    const td=row.insertCell();
    safeText(td,value);
  }
  function renderRows(tbody,items,kind='recent'){
    tbody.replaceChildren();
    for(const item of items){
      const lote=cachedLotes.find(x=>x.id===item.lote_id);
      if(!lote)continue;
      const tr=tbody.insertRow();
      cell(tr,labels[lote.modelo]||'Não identificado');
      cell(tr,item.nome);
      cell(tr,'•••'+item.cpf_final4);
      cell(tr,(modeLabels[lote.modalidade]||'Modalidade não identificada')+' · '+situation(item));
      cell(tr,fmtDate(item.atualizado_em));
      if(kind!=='recent'){
        const td=tr.insertCell();
        if(kind==='queue'&&podeReautorizar(item)){
          const botao=document.createElement('button');
          botao.type='button';botao.className='dna-button dna-button--secondary';
          botao.textContent='Reautorizar';botao.title='Somente solicitação expirada sem início de execução';
          botao.disabled=reauthorizing.has(item.id);
          botao.addEventListener('click',()=>reautorizar(item,botao));
          td.append(botao);
        }else if(kind==='queue'||kind==='audit'){
          const detail=document.createElement('button');
          detail.type='button';detail.className='dna-button dna-button--secondary';
          detail.textContent='Ver detalhes';detail.addEventListener('click',()=>showDetails(item));td.append(detail);
        }
      }
    }
    if(!tbody.children.length){
      const tr=tbody.insertRow(),td=tr.insertCell();
      td.colSpan=kind==='recent'?5:6;td.className='dna-empty-row';
      td.textContent='Nenhuma solicitação de padronização registrada.';
    }
  }
  function updateMetrics(){
    let waiting=0,running=0,completed=0,needsReview=0;
    for(const item of cachedItems){
      if(item.estado==='aguardando_worker')waiting++;
      if(item.estado==='em_execucao')running++;
      if(complete.has(item.estado))completed++;
      if(review.has(item.estado))needsReview++;
    }
    safeText($('dnaMetricWaiting'),waiting);
    safeText($('dnaMetricRunning'),running);
    safeText($('dnaMetricComplete'),completed);
    safeText($('dnaMetricReview'),needsReview);
    const note=cachedLotes.length+' lote(s) recente(s) · '+cachedItems.length+' colaborador(es) · '+
      waiting+' aguardando · '+running+' em execução · '+needsReview+' em revisão ou bloqueado(s). Atualizado '+new Date().toLocaleTimeString('pt-BR')+'.';
    safeText($('dnaQueueStatus'),note);
    safeText($('dnaAuditStatus'),note);
    safeText($('dnaRecentStatus'),cachedLotes.length?
      'Solicitações recentes. Reexecução permitida somente após a finalização segura da anterior.':
      'Nenhuma padronização solicitada até agora.');
  }
  function updateAudit(){
    const term=$('dnaAuditSearch').value.toLocaleLowerCase('pt-BR').trim();
    const filtered=cachedItems.filter(item=>{
      const lote=cachedLotes.find(x=>x.id===item.lote_id);
      if(!lote)return false;
      const hay=((labels[lote.modelo]||'')+' '+item.nome+' '+situation(item))
        .toLocaleLowerCase('pt-BR');
      return !term||hay.includes(term);
    });
    renderRows($('dnaAuditRows'),filtered.slice(0,150),'audit');
  }
  function render(){
    cachedItems.sort((a,b)=>new Date(b.atualizado_em||0)-new Date(a.atualizado_em||0));
    renderRows($('dnaRecentRows'),cachedItems.slice(0,6));
    renderRows($('dnaQueueRows'),cachedItems.slice(0,150),'queue');
    updateAudit();
    updateSelectedDetail();
    updateMetrics();
  }
  async function loadQueue(){
    if(shell.hidden||loading)return;
    loading=true;
    const busyNodes=['dnaRefresh','dnaAuditRefresh','dnaRecentRows','dnaQueueRows','dnaAuditRows'].map($);
    busyNodes.forEach(node=>node.setAttribute('aria-busy','true'));
    $('dnaRefresh').disabled=true;
    $('dnaAuditRefresh').disabled=true;
    try{
      const {data:lotes,error}=await client.from('dna_web_lotes')
        .select('id,modelo,total,modalidade,criado_em').order('criado_em',{ascending:false}).limit(75);
      if(error)throw error;
      cachedLotes=lotes||[];
      cachedItems=[];
      if(cachedLotes.length){
        const {data,error:itemError}=await client.from('dna_web_itens')
          .select('id,lote_id,ordem,nome,cpf_final4,estado,iniciado_em,resultado,atualizado_em')
          .in('lote_id',cachedLotes.map(x=>x.id)).order('atualizado_em',{ascending:false}).limit(3500);
        if(itemError)throw itemError;
        cachedItems=data||[];
      }
      render();
    }catch(_){
      const msg='Não foi possível carregar as solicitações. Os dados anteriores podem estar desatualizados.';
      safeText($('dnaQueueStatus'),msg);
      safeText($('dnaAuditStatus'),msg);
      safeText($('dnaRecentStatus'),msg);
    }finally{
      loading=false;
      busyNodes.forEach(node=>node.removeAttribute('aria-busy'));
      $('dnaRefresh').disabled=false;
      $('dnaAuditRefresh').disabled=false;
    }
  }
  function safeRequestError(err){
    const code=String(err?.code||'');
    if(code==='PGRST202'||code==='42883')return 'A função de solicitação não está disponível no Supabase. Atualize a página e verifique a publicação.';
    if(code==='42501')return 'Solicitação não autorizada ou já utilizada. Consulte o Acompanhamento antes de qualquer nova tentativa.';
    if(code==='23505')return 'Esta solicitação conflita com um lote existente. Consulte o Acompanhamento.';
    if(code==='22023')return 'Parâmetros da solicitação inválidos. Nenhuma nova tarefa foi autorizada.';
    return 'Não foi possível registrar ou confirmar o envio. Código técnico: '+(/^[A-Z0-9]{4,10}$/.test(code)?code:'indisponível')+'. Consulte o Acompanhamento.';
  }
  async function submit(){
    if(shell.dataset.readOnly==='true')return;
    if(sending||!ready||!active.has(selected()))return;
    let rows,code,mode;
    try{
      code=selected();
      mode=selectedMode();
      if(!['completa','somente_adicionar'].includes(mode)||
         (mode==='somente_adicionar'&&!modeAddEnabled))throw Error('Modalidade ainda não habilitada.');
      if(!Object.hasOwn(labels,code))throw Error('Selecione um modelo válido.');
      rows=parseRows();
      if(rows.length!==1)throw Error('Informe exatamente um colaborador.');
      $('dnaInputError').hidden=true;
    }catch(err){informError(err);message(err.message,true);return;}
    const digest=JSON.stringify([code,mode,rows]);
    if(retriesDigest!==digest){retriesDigest=digest;retryKey=crypto.randomUUID();}
    sending=true;$('dnaSubmit').setAttribute('aria-busy','true');available();
    message('Enviando solicitação única ao Supabase... Não clique novamente.');
    try{
      const {data,error}=await client.rpc('dna_web_criar_lote_v2',{
        p_modelo:code,p_itens:rows,p_idempotencia:retryKey,p_modalidade:mode,
        // Compatibilidade da API; nao exige frase digitada pelo operador.
        p_confirmacao:'APLICAR '+code
      });
      if(error)throw error;
      $('dnaNames').value='';
      $('dnaNames').dispatchEvent(new Event('input',{bubbles:true}));
      retriesDigest='';retryKey='';
      message('Solicitação registrada com segurança. Consulte o Acompanhamento.');
      await loadQueue();
      await loadModels();
      document.querySelector('[data-target="acompanhamento"]')?.click();
    }catch(err){
      await loadModels();
      await loadQueue();
      message(safeRequestError(err),true);
    }finally{sending=false;$('dnaSubmit').removeAttribute('aria-busy');available();}
  }
  $('dnaSubmit').addEventListener('click',submit);
  $('dnaNames').addEventListener('input',available);
  document.querySelectorAll('input[name="dnaMode"]').forEach(input=>input.addEventListener('change',available));
  $('dnaRefresh').addEventListener('click',()=>loadQueue());
  $('dnaAuditRefresh').addEventListener('click',()=>loadQueue());
  $('dnaAuditSearch').addEventListener('input',updateAudit);
  window.addEventListener('dna:model-change',selectedChanged);
  window.addEventListener('dna:stage-change',()=>loadQueue());
  const obs=new MutationObserver(()=>{
    if(!shell.hidden){obs.disconnect();selectedChanged();loadCapabilities();loadModels();loadQueue();}
  });
  if(shell.hidden)obs.observe(shell,{attributes:true,attributeFilter:['hidden']});
  else{selectedChanged();loadCapabilities();loadModels();loadQueue();}
  window.setInterval(()=>{if(!shell.hidden&&!document.hidden)loadQueue();},30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadQueue();});
})();