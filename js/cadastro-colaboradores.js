/* Cadastro DNA — solicitacao cifrada pelo servidor; fila supervisionada com controle de permissao. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('cadastroForm');
  const client = window.MOP_SUPABASE;
  const FILA = 'dna_cadastro_conexao_testes';
  const PERFIS = Object.freeze({CONSULTOR:'Consultor 2',SUPERVISOR:'Supervisor 2'});
  const ALLOWED_EMAILS = new Set(['crm@credvix.com','rh@credvix.com','operacional@credvix.com']);
  const RH_EMAIL = 'rh@credvix.com';
  let user = null;
  let somenteLeitura = false;
  let carregando = false;
  let testes = [];
  let atualizacao = null;
  let cadastroAtivo = false;
  let enviando = false;
  let idempotencia = crypto.randomUUID();
  let pedidos = [];
  let paginaPedidos=0, totalPedidos=0, carregandoPedidos=false;
  const TAM_PAGINA=50;
  const cancelandoPedidos=new Set();
  const repetindoPedidos=new Set();
  const TERMINAIS=new Set(['ativo','erro','revisao','cancelado']);
  let comprovanteUrl=null, comprovanteSeq=0;
  let catalogoLojas = [];
  const ESTADOS = Object.freeze({
    na_fila:'Na fila',processando:'Em execução',
    aguardando_validacao:'Validando CPF',ativo:'Validado',
    erro:'Erro',revisao:'Revisão necessária',cancelado:'Cancelado'
  });
  function numeroPedido(pedido){
    const n=String(pedido?.numero_pedido??'');
    return /^[1-9][0-9]*$/.test(n)?'#'+n.padStart(3,'0'):'—';
  }
  function rotuloStatus(status){return Object.hasOwn(ESTADOS,status)?ESTADOS[status]:'Status indisponível';}
  function temEvidenciaImpedimento(pedido){
    return pedido?.status==='revisao'&&/^rc26_impedido_(valido|invalido|rejeitado|em_analise|pendente|em_processamento|aguardando|desconhecido|ausente)$/.test(pedido?.etapa||'');
  }
  function rotuloEtapa(pedido){
    const status=pedido?.status, etapa=pedido?.etapa;
    if(temEvidenciaImpedimento(pedido))return 'CPF impedido de operar';
    if(status==='revisao'&&/^rc26_aprovado_/.test(etapa||''))return 'Teste aprovado · Bloqueio restaurado';
    if(status==='revisao'&&/^rc26_inconclusivo_/.test(etapa||''))return 'Teste de desbloqueio inconclusivo';
    if(status==='ativo')return 'CPF e usuário confirmados';
    if(status==='na_fila')return 'Aguardando processamento';
    if(status==='aguardando_validacao')return 'Aguardando resposta do DNA';
    if(status==='processando')return etapa==='validando'?'Consultando CPF':'Cadastro em andamento';
    if(status==='cancelado')return 'Pedido cancelado';
    const motivos={
      dna_limite_supervisor_atingido:'Limite de supervisores',
      dna_resposta_recusa_indicada:'Recusa do DNA',
      contrato_cadastro_incompativel:'Dados incompatíveis',
      cpf_existente_conflito_sso_sem_troca:'Divergência de SSO',
      ausente_dna_gravacao_anterior_nao_conciliada:'Conferência de cadastro anterior',
      ausente_dna_validacao_anterior_nao_conciliada:'Conferência de validação anterior',
      controle_local_preexistente:'Conferência de histórico',
      historico_local_consulta_nao_confirmada:'Conferência de histórico',
      motor_nao_confirmou_envio:'Envio não confirmado',
      piloto_cpf_sem_evidencia_ativo:'Ativação não confirmada',
      piloto_monitoramento_sem_resultado:'Validação sem confirmação',
      verificacao_manual:'Conferência necessária',
      reserva_expirada:'Execução interrompida'
    };
    if(Object.hasOwn(motivos,etapa))return motivos[etapa];
    return status==='revisao'?'Conferência necessária':status==='erro'?'Falha de processamento':'Etapa indisponível';
  }
  function estiloStatus(status){
    return Object.hasOwn(ESTADOS,status)?status:'desconhecido';
  }
  function rotuloPerfil(perfil){return perfil==='CONSULTOR'?'Consultor':perfil==='SUPERVISOR'?'Supervisor':'—';}
  function rotuloTeste(status){return status==='recebido'?'Recebido':status==='erro'?'Falha':status==='pendente'?'Aguardando robô':'—';}
  function dadosTecnicos(id,etapa){
    const painel=$('detalheTecnico');
    painel.hidden=!id;painel.open=false;
    $('detalheUuid').textContent=id||'—';
    $('detalheCodigoEtapa').textContent=etapa||'—';
  }
  function validarCPF(cpf) {
    if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
    for (let n=9;n<=10;n++) {
      let soma=0;
      for (let j=0;j<n;j++) soma+=Number(cpf[j])*(n+1-j);
      if (Number(cpf[n])!==((soma*10)%11)%10) return false;
    }
    return true;
  }
  async function carregarConfig() {
    if(somenteLeitura){
      cadastroAtivo=false;
      $('solicitar').disabled=true;
      $('cadastroEstado').textContent='● Consulta autorizada';
      $('avisoBloqueio').textContent='Consulta completa habilitada: cadastros, detalhes, históricos e comprovantes. Novas solicitações de cadastro permanecem desabilitadas.';
      return;
    }
    let piloto = false;
    try {
      const [producao,teste] = await Promise.all([
        client.from('dna_cadastro_config').select('ativo').eq('chave','cadastro_ativo').single(),
        client.from('dna_cadastro_piloto').select('habilitado,pedido_id,utilizado').eq('chave','piloto').maybeSingle()
      ]);
      piloto = !teste.error && teste.data?.habilitado === true && !producao.error && producao.data?.ativo === false;
      cadastroAtivo = (!producao.error && producao.data?.ativo === true) || piloto;
    } catch (_) {cadastroAtivo=false;piloto=false;}
    $('solicitar').disabled=enviando||!cadastroAtivo;
    $('cadastroEstado').textContent=piloto ? '● Fila aberta'
      : cadastroAtivo ? '● Solicitações habilitadas' : '● Em homologação';
    $('avisoBloqueio').textContent=piloto
      ? 'Fila aberta: envie quantos pedidos precisar, sem esperar os anteriores. O robô processa um por vez. Cancele pedidos ainda na fila pelo X no Acompanhamento.'
      : cadastroAtivo ? 'A solicitação será registrada na fila segura. O resultado depende do robô Windows.'
      : 'O envio permanece bloqueado. A produção não foi habilitada e o piloto não está disponível.';
  }
  async function atualizarMetricasCadastro(){
    const grupos=[['metricPendentes',['na_fila']],['metricExecucao',['processando','aguardando_validacao']],
      ['metricValidados',['ativo']],['metricRevisao',['revisao','erro']]];
    await Promise.all(grupos.map(async ([id,estados])=>{
      try{
        const {count,error}=await client.from('dna_cadastro_solicitacoes').select('id',{count:'exact',head:true}).in('status',estados);
        if($(id))$(id).textContent=!error && Number.isInteger(count)?String(count):'—';
      }catch(_){if($(id))$(id).textContent='—';}
    }));
  }
  function atualizarPaginacao(){
    const anterior=$('pedidosAnterior'),proximo=$('pedidosProximo'),pagina=$('pedidosPagina');
    if(anterior)anterior.disabled=carregandoPedidos||paginaPedidos===0;
    if(proximo)proximo.disabled=carregandoPedidos||(paginaPedidos+1)*TAM_PAGINA>=totalPedidos;
    if(pagina)pagina.textContent='Página '+(paginaPedidos+1)+' de '+Math.max(1,Math.ceil(totalPedidos/TAM_PAGINA));
  }
  async function cancelarPedido(pedido,botao){
    if(somenteLeitura||!user||pedido.status!=='na_fila'||cancelandoPedidos.has(pedido.id))return;
    if(!window.confirm('Cancelar o pedido '+numeroPedido(pedido)+'? O histórico será preservado.'))return;
    cancelandoPedidos.add(pedido.id);botao.disabled=true;
    const feedback=$('cancelamentoFeedback');
    if(feedback)feedback.textContent='Cancelando pedido…';
    try{
      const {data,error}=await client.functions.invoke('cadastro-dna-cancelar',{body:{id:pedido.id}});
      if(error){
        let codigo='';
        try{codigo=(await error.context?.json())?.erro||'';}catch(_){}
        if(codigo==='PEDIDO_NAO_CANCELAVEL'){
          if(feedback)feedback.textContent='O pedido já foi reservado ou concluído. Não é possível interromper uma gravação no DNA.';
        }else{
          if(feedback)feedback.textContent='Não foi possível confirmar o cancelamento. Atualize o acompanhamento antes de tentar novamente.';
        }
      }else if(data?.status==='cancelado'){
        if(feedback)feedback.textContent='Pedido '+numeroPedido(pedido)+' cancelado. O histórico foi mantido.';
      }else if(feedback)feedback.textContent='Cancelamento não confirmado. Atualize o acompanhamento.';
    }catch(_){
      if(feedback)feedback.textContent='Cancelamento não confirmado. Atualize o acompanhamento.';
    }finally{
      cancelandoPedidos.delete(pedido.id);botao.disabled=false;
      await carregarPedidos();await carregarConfig();
    }
  }
  async function repetirPedido(pedido,botao){
    if(somenteLeitura||!user||!cadastroAtivo||!TERMINAIS.has(pedido.status)||repetindoPedidos.has(pedido.id))return;
    if(!window.confirm('Repetir este pedido com os mesmos dados? Será criada uma nova solicitação; o robô consultará o DNA antes de gravar.'))return;
    const chave='dna-repeticao:'+user.id+':'+pedido.id;
    let idem;
    try{idem=sessionStorage.getItem(chave)||crypto.randomUUID();sessionStorage.setItem(chave,idem);}
    catch(_){$('cancelamentoFeedback').textContent='Armazenamento da sessão indisponível. Nenhuma repetição foi enviada.';return;}
    repetindoPedidos.add(pedido.id);botao.disabled=true;
    const feedback=$('cancelamentoFeedback');
    feedback.textContent='Repetindo solicitação…';
    try{
      const {data,error}=await client.functions.invoke('cadastro-dna-criar',{body:{acao:'repetir',id:pedido.id,idempotencia:idem}});
      if(error||!data?.id){
        const motivo=error?await mensagemRecusa(error):'';
        feedback.textContent=motivo||'Repetição não confirmada. Tente novamente pelo mesmo botão; a tentativa será identificada pela mesma chave.';
        return;
      }
      sessionStorage.removeItem(chave);
      feedback.textContent='Novo pedido enviado à fila. O pedido original permanece no histórico.';
      paginaPedidos=0;
    }catch(_){feedback.textContent='Repetição não confirmada. Use o mesmo botão para consultar ou repetir a tentativa com segurança.';}
    finally{repetindoPedidos.delete(pedido.id);botao.disabled=false;await carregarPedidos();await carregarConfig();}
  }
  function limparComprovante(){
    comprovanteSeq++;
    if(comprovanteUrl){URL.revokeObjectURL(comprovanteUrl);comprovanteUrl=null;}
    $('comprovanteImagem')?.removeAttribute('src');
    $('comprovanteDownload')?.removeAttribute('href');
    if($('comprovanteImagem'))$('comprovanteImagem').hidden=true;
    if($('comprovanteDownload'))$('comprovanteDownload').hidden=true;
    if($('comprovanteInfo'))$('comprovanteInfo').textContent='';
  }
  async function abrirComprovante(pedido){
    if(!user||(pedido.status!=='ativo'&&!temEvidenciaImpedimento(pedido)))return;
    limparComprovante();
    const seq=comprovanteSeq,usuario=user.id;
    const modal=$('comprovanteModal'),info=$('comprovanteInfo');
    $('comprovanteTitulo').textContent=(temEvidenciaImpedimento(pedido)?'Evidência de impedimento — pedido ':'Comprovante DNA — pedido ')+numeroPedido(pedido);
    info.textContent='Consultando captura protegida…';
    if(!modal.open)modal.showModal();
    try{
      const {data,error}=await client.functions.invoke('cadastro-dna-detalhe',{body:{acao:'comprovante',id:pedido.id}});
      if(seq!==comprovanteSeq||!modal.open||user?.id!==usuario)return;
      if(error)throw Error('CAPTURA_INDISPONIVEL');
      if(data?.disponivel!==true){info.textContent='Nenhuma captura foi publicada para este pedido. Cadastros anteriores à atualização não possuem comprovante automático.';return;}
      if(typeof data.png!=='string'||data.png.length>2700000)throw Error('PNG_INVALIDO');
      const bytes=Uint8Array.from(atob(data.png),c=>c.charCodeAt(0));
      if(![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('PNG_INVALIDO');
      comprovanteUrl=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
      $('comprovanteImagem').src=comprovanteUrl;$('comprovanteImagem').hidden=false;
      const download=$('comprovanteDownload');download.href=comprovanteUrl;
      download.download='comprovante-dna-'+numeroPedido(pedido).replace('#','')+'.png';download.hidden=false;
      info.textContent='Captura real do DNA • '+dataPt(data.criado_em);
    }catch(_){if(seq===comprovanteSeq)info.textContent='Não foi possível carregar o comprovante protegido.';}
  }
  async function carregarPedidos() {
    if (!user||carregandoPedidos) return;
    carregandoPedidos=true;
    const corpo=$('filaCadastroRows');
    corpo.setAttribute('aria-busy','true');
    $('atualizarCadastros').setAttribute('aria-busy','true');
    $('atualizarCadastros').disabled=true;atualizarPaginacao();
    try {
      const inicio=paginaPedidos*TAM_PAGINA;
      const {data,error,count}=await client.from('dna_cadastro_solicitacoes')
        .select('id,numero_pedido,cpf_final4,lojas,perfil,subperfil,status,etapa,motivo_publico,atualizado_em',{count:'exact'})
        .order('criado_em',{ascending:false}).order('id',{ascending:false}).range(inicio,inicio+TAM_PAGINA-1);
      if(error)throw new Error('fila_inacessivel');
      pedidos=data||[];totalPedidos=count??pedidos.length;
      corpo.replaceChildren();
      for(const pedido of pedidos){
        const tr=document.createElement('tr');
        const celula=(valor,classe)=>{const td=document.createElement('td');td.textContent=String(valor||'—');if(classe)td.className=classe;tr.append(td);return td;};
        celula(numeroPedido(pedido),'cvx-pedido-numero');
        celula('CPF •••• '+String(pedido.cpf_final4||'—'),'cvx-pedido-cpf');
        celula((pedido.lojas||[]).join(', '),'cvx-pedido-loja');
        celula(rotuloPerfil(pedido.perfil));
        const estado=document.createElement('td');estado.className='cvx-pedido-estado';
        const badge=document.createElement('span');badge.className='cvx-status cvx-status--'+estiloStatus(pedido.status);badge.textContent=rotuloStatus(pedido.status);
        const etapa=document.createElement('small');etapa.className='cvx-pedido-etapa';etapa.textContent=rotuloEtapa(pedido);
        estado.append(badge,etapa);tr.append(estado);
        const atualizado=celula(dataPt(pedido.atualizado_em),'cvx-pedido-data');
        const td=document.createElement('td'),botao=document.createElement('button');
        td.className='cvx-pedido-acoes';const grupo=document.createElement('div');grupo.className='cvx-pedido-acoes-grupo';td.append(grupo);
        botao.type='button';botao.textContent='Visualizar';botao.className='cvx-btn cvx-btn--outline';
        botao.title='Visualizar pedido '+numeroPedido(pedido);botao.setAttribute('aria-label',botao.title);
        botao.addEventListener('click',()=>mostrarPedido(pedido,botao));
        grupo.append(botao);
        if(!somenteLeitura&&TERMINAIS.has(pedido.status)){
          const repetir=document.createElement('button');
          repetir.type='button';repetir.innerHTML='<svg width="16" height="16" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#rotate-ccw"/></svg>';repetir.className='cvx-btn cvx-btn--outline cvx-acao-icon';
          repetir.title='Repetir cadastro';repetir.setAttribute('aria-label','Repetir cadastro '+numeroPedido(pedido));
          repetir.disabled=repetindoPedidos.has(pedido.id)||!cadastroAtivo;
          repetir.addEventListener('click',()=>repetirPedido(pedido,repetir));grupo.append(repetir);
        }
        if(pedido.status==='ativo'||temEvidenciaImpedimento(pedido)){
          const print=document.createElement('button');
          print.type='button';print.textContent=temEvidenciaImpedimento(pedido)?'Evidência':'Comprovante';print.className='cvx-btn cvx-btn--outline cvx-acao-icon';
          print.title='Visualizar e salvar captura real do DNA';
          print.addEventListener('click',()=>abrirComprovante(pedido));grupo.append(print);
        }
        if(!somenteLeitura&&pedido.status==='na_fila'){
          const cancelar=document.createElement('button');
          cancelar.type='button';cancelar.innerHTML='<svg width="16" height="16" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#x"/></svg>';cancelar.className='cvx-cancelar-pedido';
          cancelar.title='Cancelar pedido ainda na fila';
          cancelar.setAttribute('aria-label','Cancelar pedido '+numeroPedido(pedido));
          cancelar.disabled=cancelandoPedidos.has(pedido.id);
          cancelar.addEventListener('click',()=>cancelarPedido(pedido,cancelar));
          grupo.append(cancelar);
        }
        tr.append(td);corpo.append(tr);
      }
      if(!pedidos.length){
        const tr=document.createElement('tr'),td=document.createElement('td');
        td.colSpan=7;td.textContent='Nenhuma solicitação nesta página.';
        tr.append(td);corpo.append(tr);
      }
      $('filaCadastroInfo').textContent=totalPedidos+' solicitações registradas. '+pedidos.length+' nesta página.';
    }catch(_){$('filaCadastroInfo').textContent='Fila indisponível ou sem permissão para este usuário.';}
    finally{carregandoPedidos=false;corpo.removeAttribute('aria-busy');$('atualizarCadastros').removeAttribute('aria-busy');$('atualizarCadastros').disabled=false;atualizarPaginacao();await atualizarMetricasCadastro();}
  }
  async function mostrarEventos(pedidoId) {
    const lista=$('eventosLista');
    lista.replaceChildren();
    $('eventosInfo').textContent='Consultando histórico autorizado…';
    try {
      const {data,error}=await client.from('dna_cadastro_eventos')
        .select('tipo,detalhe_publico,criado_em')
        .eq('solicitacao_id',pedidoId)
        .order('criado_em',{ascending:true}).limit(100);
      if(error)throw new Error('historico_indisponivel');
      for(const evento of data||[]){
        const linha=document.createElement('li');
        const tipo=document.createElement('b');
        tipo.textContent=String(evento.tipo||'Evento');
        const texto=document.createElement('span');
        // Os detalhes sao mensagens tecnicas, nunca HTML.
        texto.textContent=dataPt(evento.criado_em)+
          (evento.detalhe_publico?' · '+String(evento.detalhe_publico):'');
        linha.append(tipo,texto);lista.append(linha);
      }
      $('eventosInfo').textContent=(data||[]).length
        ? 'Histórico atualizado.':'Nenhum evento publicado para esta solicitação.';
    }catch(_){
      $('eventosInfo').textContent='Não foi possível acessar os eventos desta solicitação.';
    }
  }
  function formatarCPF(value){
    const v=String(value||'').replace(/\D/g,'');
    return v.length===11?v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'):String(value||'—');
  }
  function formatarTelefone(value){
    const v=String(value||'').replace(/\D/g,'');
    if(v.length===11)return v.replace(/(\d{2})(\d{5})(\d{4})/,'($1) $2-$3');
    if(v.length===10)return v.replace(/(\d{2})(\d{4})(\d{4})/,'($1) $2-$3');
    return String(value||'—');
  }
  function formatarNascimento(value){
    const v=String(value||'');
    const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m?m[3]+'/'+m[2]+'/'+m[1]:(v||'—');
  }
  function limparDadosColaborador(){
    const card=$('dadosColaboradorCard');
    if(card)card.hidden=true;
    for(const id of ['colaboradorNome','colaboradorCpf','colaboradorNascimento','colaboradorEmail',
      'colaboradorTelefone','colaboradorLoja','colaboradorPerfil','colaboradorSubperfil']){
      if($(id))$(id).textContent='—';
    }
    if($('dadosColaboradorInfo'))$('dadosColaboradorInfo').textContent='';
  }
  async function mostrarPedido(pedido,botao){
    const textoOriginal=botao?.textContent||'Visualizar pedido';
    if(botao){botao.disabled=true;botao.textContent='Carregando…';}
    limparDadosColaborador();
    $('detalheId').textContent=numeroPedido(pedido);
    $('detalheEtapa').textContent=rotuloEtapa(pedido);
    dadosTecnicos(pedido.id,pedido.etapa);
    $('detalheAtualizado').textContent=dataPt(pedido.atualizado_em);
    $('detalheSituacao').textContent=rotuloStatus(pedido.status);
    $('detalheStatus').textContent=rotuloStatus(pedido.status);
    $('detalheStatus').dataset.status=estiloStatus(pedido.status);
    $('detalheTexto').textContent=pedido.motivo_publico||
      'Acompanhe o pedido no DNA. Sem confirmação explícita, o status não será Validado.';
    $('dadosColaboradorCard').hidden=false;
    $('dadosColaboradorInfo').textContent='Carregando dados protegidos do colaborador…';
    aba('detalhe');
    try{
      const {data,error}=await client.functions.invoke('cadastro-dna-detalhe',{body:{id:pedido.id}});
      if(error||!data?.colaborador)throw new Error('DETALHE_INDISPONIVEL');
      const c=data.colaborador;
      $('colaboradorNome').textContent=String(c.nome||'—');
      $('colaboradorCpf').textContent=formatarCPF(c.cpf);
      $('colaboradorNascimento').textContent=formatarNascimento(c.nascimento);
      $('colaboradorEmail').textContent=String(c.email||'—');
      $('colaboradorTelefone').textContent=formatarTelefone(c.telefone);
      $('colaboradorLoja').textContent=Array.isArray(c.lojas)&&c.lojas.length
        ? c.lojas.map(l=>String(l.codigo||'')+(l.nome?' — '+String(l.nome):'')).join(', ')
        : '—';
      $('colaboradorPerfil').textContent=c.perfil==='CONSULTOR'?'Consultor':
        c.perfil==='SUPERVISOR'?'Supervisor':String(c.perfil||'—');
      $('colaboradorSubperfil').textContent=String(c.subperfil||'—').replaceAll('_',' ');
      $('dadosColaboradorInfo').textContent='Dados descriptografados apenas para esta visualização. O acesso foi registrado no histórico.';
    }catch(_){
      $('dadosColaboradorInfo').textContent='Não foi possível carregar os dados protegidos deste pedido.';
    }finally{
      await mostrarEventos(pedido.id);
      if(botao){botao.disabled=false;botao.textContent=textoOriginal;}
    }
  }
  async function enviarCadastro() {
    if(somenteLeitura){
      $('formFeedback').textContent='Esta conta possui acesso somente para acompanhamento e não pode criar solicitações.';
      return;
    }
    if (!cadastroAtivo || !user || enviando) return;
    if(!conferir()) return;
    const cpf=form.elements.namedItem('cpf').value.replace(/\D/g,'');
    const dados={
      idempotencia,
      nome:form.elements.namedItem('nome').value.trim(),
      cpf,
      nascimento:normalizarNascimento(form.elements.namedItem('nascimento').value),
      email:form.elements.namedItem('email').value.trim(),
      telefone:form.elements.namedItem('telefone').value.replace(/\D/g,''),
      perfil:form.elements.namedItem('perfil').value,
      lojas:[form.elements.namedItem('loja').value]
    };
    enviando=true;
    $('solicitar').disabled=true;
    $('solicitar').setAttribute('aria-busy','true');
    $('formFeedback').textContent='Enviando pedido à API segura…';
    try {
      const {data,error}=await client.functions.invoke('cadastro-dna-criar',{body:dados});
      if(error) {
        const mensagem=await mensagemRecusa(error);
        if(mensagem) {
          $('formFeedback').textContent=mensagem;
          await carregarConfig();
          await carregarPedidos();
          return;
        }
        throw new Error('RESPOSTA_NAO_CONFIRMADA');
      }
      if(!data?.id)throw new Error('RESPOSTA_NAO_CONFIRMADA');
      $('formFeedback').textContent='Pedido registrado. Acompanhe a fila; isso ainda não confirma cadastro no DNA.';
      form.reset();idempotencia=crypto.randomUUID();paginaPedidos=0;limparErrosCampos();validarLojaDigitada();
      await carregarConfig();
      await carregarPedidos();
      aba('acompanhamento');
    }catch(_){
      $('formFeedback').textContent=
        'Não foi possível confirmar o envio. Antes de tentar novamente, confira o acompanhamento para evitar duplicação.';
      // Sem resposta conclusiva, NUNCA gerar nova idempotencia nem repetir automaticamente.
    }finally{
      enviando=false;
      $('solicitar').removeAttribute('aria-busy');
      $('solicitar').disabled=somenteLeitura||!cadastroAtivo;
    }
  }
  const html = document.documentElement;

  function dataPt(v) {
    const d = new Date(v);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR') : '—';
  }
  function aba(nome, atualizarHash = true) {
    if (!['solicitacao','acompanhamento','detalhe'].includes(nome)) nome='solicitacao';
    if(somenteLeitura&&nome==='solicitacao') nome='acompanhamento';
    if(nome!=='detalhe'){limparDadosColaborador();dadosTecnicos(null,null);}
    document.querySelectorAll('[data-view]').forEach(p => p.hidden = p.dataset.view !== nome);
    document.querySelectorAll('[data-tab]').forEach(btn => {
      if (btn.dataset.tab === nome) btn.setAttribute('aria-current','page');
      else btn.removeAttribute('aria-current');
    });
    if (atualizarHash && location.hash.slice(1) !== nome) {
      history.replaceState(null,'','#'+nome);
    }
  }
  function resumo() {
    const perfil = form.elements.namedItem('perfil').value;
    const codigoLoja = form.elements.namedItem('loja').value;
    const lojaSelecionada = catalogoLojas.find(l => l.codigo === codigoLoja);
    $('subperfilOficial').value = PERFIS[perfil] || 'Selecione o perfil';
    $('resumoLoja').textContent = lojaSelecionada ? lojaSelecionada.label : '—';
    $('resumoPerfil').textContent = perfil === 'CONSULTOR' ? 'Consultor' :
      perfil === 'SUPERVISOR' ? 'Supervisor' : '—';
    $('resumoSubperfil').textContent = PERFIS[perfil] || '—';
  }
  function limparFeedback() { $('formFeedback').textContent=''; }
  const camposValidacao=['nome','cpf','nascimento','email','telefone','lojaBusca','perfil'];
  function normalizarNascimento(valor, hoje = new Date()) {
    const texto=String(valor||'').trim();
    let dia,mes,ano;
    const br=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
    const iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    const compacto=/^(\d{2})(\d{2})(\d{4})$/.exec(texto);
    if(br||compacto){[,dia,mes,ano]=br||compacto;}
    else if(iso){[,ano,mes,dia]=iso;}
    else return '';
    if(ano==='0000')return '';
    const dataISO=ano+'-'+mes.padStart(2,'0')+'-'+dia.padStart(2,'0');
    const data=new Date(dataISO+'T12:00:00Z');
    const limite=String(hoje.getFullYear()).padStart(4,'0')+'-'+String(hoje.getMonth()+1).padStart(2,'0')+'-'+String(hoje.getDate()).padStart(2,'0');
    return Number.isFinite(data.getTime())&&data.toISOString().slice(0,10)===dataISO&&dataISO<=limite?dataISO:'';
  }
  function erroCampo(nome) {
    const campo=form.elements.namedItem(nome);
    const v=campo.value.trim();
    if(nome==='nome') {
      const n=v.replace(/\s+/g,' ');
      return n.length>=5 && n.length<=140 && n.includes(' ') ? '' : 'Informe o nome completo (nome e sobrenome).';
    }
    if(nome==='cpf') return validarCPF(v.replace(/\D/g,'')) ? '' : 'Informe um CPF válido com 11 dígitos.';
    if(nome==='nascimento') return normalizarNascimento(v) ? '' : 'Informe uma data de nascimento válida, não futura (dd/mm/aaaa).';
    if(nome==='email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length<=254 ? '' : 'Informe um e-mail válido.';
    if(nome==='telefone') return /^\d{10,11}$/.test(v.replace(/\D/g,'')) ? '' : 'Informe o DDD e o telefone com 10 ou 11 dígitos.';
    if(nome==='lojaBusca') return form.elements.namedItem('loja').value && catalogoLojas.some(l=>l.codigo===form.elements.namedItem('loja').value) ? '' : 'Selecione uma loja válida do catálogo.';
    if(nome==='perfil') return Object.hasOwn(PERFIS,v) ? '' : 'Selecione o perfil.';
    return '';
  }
  function marcarCampo(nome,mensagem) {
    const campo=form.elements.namedItem(nome);
    const id='erro-cadastro-'+nome;
    let aviso=$(id);
    if(!aviso){
      aviso=document.createElement('span');
      aviso.id=id;aviso.className='cvx-field-error';
      aviso.hidden=true;
      campo.closest('label').append(aviso);
      const descritos=(campo.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
      campo.setAttribute('aria-describedby',[...new Set([...descritos,id])].join(' '));
    }
    aviso.textContent=mensagem;aviso.hidden=!mensagem;
    if(mensagem)campo.setAttribute('aria-invalid','true');
    else campo.removeAttribute('aria-invalid');
  }
  function limparErrosCampos(){
    for(const nome of camposValidacao)marcarCampo(nome,'');
  }
  function conferir(){
    validarLojaDigitada();
    const invalidos=[];
    for(const nome of camposValidacao){
      const erro=erroCampo(nome);
      marcarCampo(nome,erro);
      if(erro)invalidos.push(nome);
    }
    if(invalidos.length){
      $('formFeedback').textContent='Corrija os campos destacados. Nenhum pedido foi enviado.';
      form.elements.namedItem(invalidos[0]).focus();
      return false;
    }
    return true;
  }
  const mensagensRecusa=Object.freeze({
    CPF_JA_SOLICITADO:'Este CPF já possui uma solicitação registrada. Consulte o acompanhamento; não será criado outro pedido.',
    IDEMPOTENCIA_CONFLITANTE:'Os dados divergem da solicitação anterior. Consulte o acompanhamento antes de iniciar outra solicitação.',
    PILOTO_JA_CONSUMIDO:'O piloto já possui um pedido. Consulte o acompanhamento.',
    PILOTO_DESABILITADO:'O piloto não está disponível para esta conta.',
    PILOTO_REQUER_FILA_VAZIA:'Existe uma inconsistência na fila supervisionada. Consulte o acompanhamento antes de reenviar.',
    CONFLITO_REGISTRO:'Conflito de registro. Consulte o acompanhamento ou solicite revisão administrativa.',
    '23505':'Conflito de registro. Consulte o acompanhamento ou solicite revisão administrativa.',
    LOJA_INVALIDA:'A loja informada não está ativa ou autorizada. Selecione outra loja.',
    LOJAS_INVALIDAS:'Selecione uma loja válida.',
    COLABORADOR_INVALIDO:'Confira o nome completo e o CPF.',
    DATA_INVALIDA:'Confira a data de nascimento.',
    EMAIL_INVALIDO:'Confira o e-mail.',
    TELEFONE_INVALIDO:'Confira o telefone com DDD.',
    PERFIL_OU_SUBPERFIL_INVALIDO:'Confira o perfil escolhido.',
    IDEMPOTENCIA_INVALIDA:'Identificador da solicitação inválido. Consulte o acompanhamento antes de recarregar a página.',
    PARAMETROS_INVALIDOS:'Os dados foram recusados. Confira os campos.',
    DADOS_INVALIDOS:'Os dados foram recusados. Confira os campos.',
    ENTRADA_INVALIDA:'Os dados foram recusados. Confira os campos.',
    '22023':'Os dados foram recusados. Confira os campos.',
    '42501':'A solicitação não está autorizada. Confira as permissões e a disponibilidade do piloto.',
    ACESSO_ADMIN_NEGADO:'Sua conta não está autorizada a enviar esta solicitação.',
    SESSAO_INVALIDA:'Sua sessão expirou. Entre novamente antes de solicitar.',
    AUTENTICACAO_OBRIGATORIA:'Entre novamente antes de solicitar.',
    ORIGEM_NAO_PERMITIDA:'Endereço do site não autorizado. Contate o administrador.',
    REQUISICAO_GRANDE:'Os dados excedem o limite permitido.'
  });
  async function mensagemRecusa(error){
    const resposta=error?.context;
    if(!resposta || ![400,401,403,409,413].includes(resposta.status))return '';
    let code='';
    try{code=(await resposta.json())?.erro||'';}catch(_){}
    if(Object.hasOwn(mensagensRecusa,code))return mensagensRecusa[code];
    if(resposta.status===409)return mensagensRecusa.CONFLITO_REGISTRO;
    if(resposta.status===401)return mensagensRecusa.SESSAO_INVALIDA;
    if(resposta.status===403)return mensagensRecusa.ACESSO_ADMIN_NEGADO;
    if(resposta.status===413)return mensagensRecusa.REQUISICAO_GRANDE;
    return mensagensRecusa.DADOS_INVALIDOS;
  }
  function mostrarDetalhe(item) {
    limparDadosColaborador();
    $('eventosLista').replaceChildren();
    $('eventosInfo').textContent='Este registro é somente um teste de conectividade.';
    $('detalheId').textContent = item ? 'Teste de conexão' : '—';
    $('detalheEtapa').textContent = item ? rotuloTeste(item.status) : '—';
    delete $('detalheStatus').dataset.status;
    dadosTecnicos(item?.id,item?.etapa);
    $('detalheAtualizado').textContent = item ? dataPt(item.atualizado_em) : '—';
    $('detalheSituacao').textContent = item ? 'Teste de conectividade' : 'Fluxo ilustrativo';
    $('detalheStatus').textContent = item?.status === 'recebido' ? 'Teste recebido' :
      item?.status === 'erro' ? 'Falha na conectividade' :
      item ? 'Aguardando serviço Windows' : 'Aguardando homologação';
    $('detalheTexto').textContent = item
      ? 'Este registro não contém dados de colaboradores e não executa ações no DNA.'
      : 'Selecione um teste de conectividade no acompanhamento para visualizar seu registro.';
    aba('detalhe');
  }
  let consultando35=false;
  async function avisoSenha35() {
    if (!user || consultando35) return;
    consultando35=true;
    let box=$('senha35');
    if (!box) {
      box=document.createElement('section');
      box.id='senha35';
      box.hidden=true;
      box.setAttribute('role','alert');
      box.style.cssText='margin:12px 0;padding:16px;border:1px solid #c88613;border-left:5px solid #995300;border-radius:10px;color:#603600;background:#fff7de;line-height:1.5';
      const title=document.createElement('strong'), hint=document.createElement('div');
      title.id='titulo35';
      hint.id='orientacao35';
      box.append(title,hint);
      $('cadastroMain').querySelector('.cvx-page-title').after(box);
    }
    const titulo=$('titulo35'), dica=$('orientacao35');
    try {
      const {data,error}=await client.rpc('dna_aviso_senha_rc35');
      if (error || !['expirada','troca','conferir','livre'].includes(data)) throw Error();
      box.hidden=data==='livre';
      titulo.textContent=({expirada:'Senha do DNA expirada. Fila pausada.',troca:'O DNA exige a troca de senha. Fila pausada.',conferir:'Verifique o acesso ao DNA. Fila pausada.'})[data]||'';
      dica.textContent=box.hidden?'':(somenteLeitura?'Avise o responsável pelo robô. ':((data==='conferir'?'Confira o acesso':'Atualize a senha')+' no DNA. No computador do robô, salve a credencial pela opção 3 do INICIAR_ROBO.bat. Mantenha o robô e a retomada parados até a confirmação do acesso. '))+'Os pedidos em espera continuam na fila. Não os reenvie.';
    } catch (_) {
      if (box.hidden) {
        titulo.textContent='Não foi possível consultar o aviso de acesso ao DNA.';
        dica.textContent='';
        box.hidden=false;
      }
    } finally {consultando35=false;}
  }
  async function atualizarConexao() {
    void avisoSenha35();
    if (!user || carregando) return;
    carregando = true;
    $('atualizar').disabled = true;
    try {
      const {data,error} = await client.from(FILA)
        .select('id,tipo,status,etapa,criado_em,atualizado_em')
        .order('criado_em',{ascending:false}).limit(50);
      if (error) throw new Error('fila_indisponivel');
      testes = data || [];
      const corpo = $('filaRows');
      corpo.replaceChildren();
      for (const item of testes) {
        const tr = document.createElement('tr');
        for (const valor of ['Conectividade', rotuloTeste(item.status),dataPt(item.atualizado_em)]) {
          const td = document.createElement('td');
          td.textContent = valor;
          tr.append(td);
        }
        const td = document.createElement('td');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Detalhes';
        button.addEventListener('click',() => mostrarDetalhe(item));
        td.append(button);tr.append(td);corpo.append(tr);
      }
      if (!testes.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan=4;
        td.textContent='Nenhum teste de conectividade cadastrado.';
        tr.append(td);corpo.append(tr);
      }

      $('filaInfo').textContent = testes.length
        ? testes.length + ' testes de conectividade listados. Nenhum cadastro DNA executado.'
        : 'Nenhum teste de conectividade registrado.';
    } catch (_) {
      $('filaInfo').textContent='Não foi possível consultar a fila de testes. Verifique a sessão.';
    } finally {
      carregando = false;
      $('atualizar').disabled=false;
    }
  }
  async function testarConexao() {
    if(somenteLeitura){
      $('filaInfo').textContent='Esta conta possui acesso somente para acompanhamento.';
      return;
    }
    if (!user) return;
    $('testarConexao').disabled=true;
    $('filaInfo').textContent='Enviando teste de conectividade sem dados pessoais…';
    try {
      const {data,error} = await client.from(FILA).insert({
        solicitante_id:user.id,tipo:'ping',status:'pendente',etapa:'aguardando_robo'
      }).select('id').single();
      if (error || !data?.id) throw new Error('insert_falhou');
      await atualizarConexao();
      $('filaInfo').textContent='Teste enviado ao Supabase. O serviço Windows ainda não está conectado.';
    } catch (_) {
      $('filaInfo').textContent='Falha no teste de conexão. Nenhum cadastro foi solicitado.';
    } finally {
      $('testarConexao').disabled=false;
    }
  }
  function normalizarBusca(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  }
  function validarLojaDigitada() {
    const pesquisa = normalizarBusca($('lojaBusca').value);
    const exatas = catalogoLojas.filter(loja =>
      pesquisa === normalizarBusca(loja.label) ||
      pesquisa === normalizarBusca(loja.codigo) ||
      pesquisa === normalizarBusca(loja.nome)
    );
    const selecionada = exatas.length === 1 ? exatas[0] : null;
    $('lojaSelect').value = selecionada?.codigo || '';
    $('lojaFeedback').textContent = selecionada
      ? 'Loja selecionada: ' + selecionada.label
      : pesquisa ? 'Loja não confirmada. Digite o código completo ou selecione uma sugestão.'
        : 'Digite o código ou parte do nome e escolha uma loja.';
    resumo();
    if($('lojaBusca').hasAttribute('aria-invalid'))marcarCampo('lojaBusca',erroCampo('lojaBusca'));
    return Boolean(selecionada);
  }
  let consultaLojaSeq = 0;
  async function verificarCodigoLoja() {
    const codigo = $('lojaBusca').value.trim();
    if (!/^\d{5}$/.test(codigo) || !user || catalogoLojas.some(loja => loja.codigo === codigo)) {
      validarLojaDigitada();
      return;
    }
    const seq = ++consultaLojaSeq;
    $('lojaFeedback').textContent = 'Consultando a loja ' + codigo + '…';
    const {data,error} = await client.from('franquias_mop')
      .select('codigo,nome').eq('codigo',codigo).eq('ativo',true).limit(2);
    if (seq !== consultaLojaSeq || $('lojaBusca').value.trim() !== codigo) return;
    if (error) {
      $('lojaFeedback').textContent = 'Falha na consulta ao Supabase. Verifique sua sessão.';
      return;
    }
    if (data?.length === 1) {
      const loja = {codigo:String(data[0].codigo),nome:String(data[0].nome),
        label:String(data[0].codigo)+' — '+String(data[0].nome)};
      catalogoLojas = [...catalogoLojas.filter(l => l.codigo !== loja.codigo),loja];
      const opt = document.createElement('option');
      opt.value = loja.codigo;
      opt.label = loja.nome;
      $('lojasDisponiveis').append(opt);
      validarLojaDigitada();
    } else {
      $('lojaFeedback').textContent = 'Código não disponível para sua conta. Procure o administrador.';
    }
  }
  function renderLojas(lojas) {
    const lista = $('lojasDisponiveis');
    lista.replaceChildren();
    catalogoLojas = (lojas || []).map(loja => {
      const codigo = String(loja.codigo);
      const nome = String(loja.nome);
      return {codigo,nome,label:codigo+' — '+nome};
    });
    for (const loja of catalogoLojas) {
      const opt = document.createElement('option');
      opt.value = loja.codigo;
      opt.label = loja.nome;
      lista.append(opt);
    }
    validarLojaDigitada();
  }
  async function init() {
    $('solicitar').disabled = true;
    $('testarConexao').disabled = true;
    $('atualizar').disabled = true;
    aba(location.hash.slice(1),false);
    if (!client) {
      $('cadastroShell').hidden=true;
      $('cadastroMain').hidden=true;
      $('cadastroDenied').hidden=false;
      html.classList.remove('mop-shell-loading');
      return;
    }
    try {
      const {data,error}=await client.auth.getUser();
      if (error || !data?.user) {location.replace('index.html');return;}
      if (!ALLOWED_EMAILS.has((data.user.email||'').trim().toLowerCase())) {
        $('cadastroShell').hidden=true;
      $('cadastroMain').hidden=true;
      $('cadastroDenied').hidden=false;
        html.classList.remove('mop-shell-loading');
        return;
      }
      user=data.user;
      somenteLeitura=[RH_EMAIL,'operacional@credvix.com'].includes((data.user.email||'').trim().toLowerCase());
      $('cadastroShell').hidden=false;
      window.MOP_SHELL?.setUser(user);
      $('atualizar').disabled=false;
      $('testarConexao').disabled=somenteLeitura;
      if(somenteLeitura){
        const tabSolicitacao=document.querySelector('[data-tab="solicitacao"]');
        if(tabSolicitacao)tabSolicitacao.hidden=true;
        $('testarConexao').hidden=true;
        const dicaCancelamento=$('cancelamentoFeedback')?.nextElementSibling;
        if(dicaCancelamento?.classList.contains('cvx-hint'))dicaCancelamento.hidden=true;
        aba('acompanhamento',false);
      }
      $('cadastroMain').hidden=false;
      const lojas = await client.from('franquias_mop')
        .select('codigo,nome').eq('ativo',true).order('nome').limit(2000);
      if (!lojas.error && Array.isArray(lojas.data)) {
        renderLojas(lojas.data);
        if (!$('lojaBusca').value.trim())
          $('lojaFeedback').textContent='Catálogo carregado: '+lojas.data.length+
            ' lojas disponíveis. Digite o código exato (ex.: 55634) ou escolha pelo nome.';
      } else {
        $('lojaFeedback').textContent='Não foi possível carregar o catálogo. Verifique sua sessão e tente novamente.';
      }
      await carregarConfig();
      await carregarPedidos();
      await atualizarConexao();
      atualizacao = window.setInterval(() => {
        if (user && !document.hidden) {atualizarConexao();carregarPedidos();if(!enviando)carregarConfig();}
      },15000);
    } catch (_) {
      $('cadastroShell').hidden=true;
      $('cadastroMain').hidden=true;
      $('cadastroDenied').hidden=false;
      html.classList.remove('mop-shell-loading');
    }
  }

  document.querySelectorAll('[data-tab]').forEach(btn =>
    btn.addEventListener('click',() => aba(btn.dataset.tab)));
  $('voltarFila').addEventListener('click',()=>aba('acompanhamento'));
  form.elements.namedItem('perfil').addEventListener('change',resumo);
  $('lojaBusca').addEventListener('input',() => {
    consultaLojaSeq++;
    validarLojaDigitada();
    if (/^\d{5}$/.test($('lojaBusca').value.trim())) verificarCodigoLoja();
  });
  $('lojaBusca').addEventListener('change',verificarCodigoLoja);
  $('lojaBusca').addEventListener('blur',verificarCodigoLoja);
  form.elements.namedItem('nascimento').addEventListener('blur',event=>{
    const campo=event.target;
    const data=normalizarNascimento(campo.value);
    if(data)campo.value=data.slice(8,10)+'/'+data.slice(5,7)+'/'+data.slice(0,4);
  });
  form.addEventListener('input',event=>{
    limparFeedback();
    const nome=event.target.name;
    if(camposValidacao.includes(nome) && event.target.hasAttribute('aria-invalid'))marcarCampo(nome,erroCampo(nome));
  });
  for(const nome of camposValidacao){
    const campo=form.elements.namedItem(nome);
    campo.addEventListener('blur',()=>{if(campo.value.trim() || campo.hasAttribute('aria-invalid'))marcarCampo(nome,erroCampo(nome));});
    campo.addEventListener('change',()=>{if(nome!=='lojaBusca')marcarCampo(nome,erroCampo(nome));});
  }
  form.addEventListener('submit',event => {event.preventDefault();enviarCadastro();});
  $('testarConexao').addEventListener('click',testarConexao);
  $('atualizar').addEventListener('click',atualizarConexao);
  $('comprovanteFechar').addEventListener('click',()=>$('comprovanteModal').close());
  $('comprovanteModal').addEventListener('close',limparComprovante);
  window.addEventListener('pagehide',limparComprovante);
  $('atualizarCadastros').addEventListener('click',carregarPedidos);
  $('pedidosAnterior')?.addEventListener('click',()=>{if(!carregandoPedidos&&paginaPedidos>0){paginaPedidos--;carregarPedidos();}});
  $('pedidosProximo')?.addEventListener('click',()=>{if(!carregandoPedidos&&(paginaPedidos+1)*TAM_PAGINA<totalPedidos){paginaPedidos++;carregarPedidos();}});
  window.addEventListener('hashchange',()=>aba(location.hash.slice(1),false));
  window.addEventListener('pagehide',()=>{if(atualizacao)clearInterval(atualizacao);});
  resumo();
  init();
})();