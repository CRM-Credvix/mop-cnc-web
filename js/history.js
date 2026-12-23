window.MOP_EMISSOES = window.MOP_EMISSOES || {};
window.MOP_EMISSOES.mountHistory = async function(user, {signal}={}){
  if(!user)return;
  const D=window.MOP_DATA,root=document.querySelector('.app-main main.content');
  const $=id=>root.querySelector('#'+id);
  const search=$('historySearch'),status=$('statusFilter'),from=$('historyFrom'),to=$('historyTo'),order=$('historyOrder'),body=$('historyTableBody'),empty=$('historyEmpty'),prev=$('historyPrev'),next=$('historyNext'),count=$('historyCount');
  const pageSize=15,batchSize=200;
  let all=[],page=0,loading=true,failed=false;
  function localDate(v){
    const d=new Date(v);if(!v||!Number.isFinite(d.getTime()))return '';
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }
  function render(){
    if(loading||failed||!root.isConnected)return;
    const q=search.value.trim().toLowerCase(),st=status.value,lo=from.value,hi=to.value;
    const invalid=!!(lo&&hi&&lo>hi);
    to.setAttribute('aria-invalid',String(invalid));
    const rows=invalid?[]:all.filter(x=>{
      const day=localDate(x.criado_em);
      return (!st||x.status===st)&&(!lo||(day&&day>=lo))&&(!hi||(day&&day<=hi))&&(!q||[D.pedidoNumero(x),x.franquia_codigo,x.franquia_nome,x.whatsapp].some(v=>String(v??'').toLowerCase().includes(q)));
    });
    if(order.value==='asc')rows.reverse();
    page=Math.max(0,Math.min(page,Math.ceil(rows.length/pageSize)-1));
    const offset=page*pageSize;
    body.innerHTML=rows.slice(offset,offset+pageSize).map(x=>`
      <tr><td><strong>#${D.escapeHtml(D.pedidoNumero(x))}</strong></td><td>${D.formatDate(x.criado_em)}</td>
      <td><strong>${D.escapeHtml(x.franquia_codigo)}</strong><br><small>${D.escapeHtml(x.franquia_nome)}</small></td>
      <td>${D.escapeHtml(x.whatsapp)}</td><td>${D.statusBadge(x.status)}</td>
      <td><a class="table-action" aria-label="Ver detalhes do pedido" title="Ver detalhes" href="pedido.html?id=${encodeURIComponent(x.id)}"><svg width="22" height="22" aria-hidden="true" class="cv-icon"><use href="icons.svg#chevron-right"/></svg></a></td></tr>`).join('');
    empty.hidden=rows.length>0;empty.textContent=invalid?'A data inicial deve ser anterior ou igual à data final.':'Nenhum pedido encontrado com os filtros atuais.';
    count.textContent=rows.length?`${offset+1}–${Math.min(offset+pageSize,rows.length)} de ${rows.length} pedidos`:'0 pedidos';
    prev.disabled=page===0;next.disabled=offset+pageSize>=rows.length;
  }
  function reset(){page=0;render();}
  search.addEventListener('input',reset);
  [status,from,to,order].forEach(el=>el.addEventListener('change',reset));
  $('clearFilters').addEventListener('click',()=>{search.value='';status.value='';from.value='';to.value='';order.value='desc';reset();});
  prev.addEventListener('click',()=>{page--;render();});next.addEventListener('click',()=>{page++;render();});
  if(new URLSearchParams(location.search).get('acesso')==='negado')D.showPageError('Pedido indisponível ou acesso não autorizado.');
  body.setAttribute('aria-busy','true');
  body.innerHTML='<tr><td colspan="6"><span class="hub-skeleton" aria-hidden="true"></span><span class="hub-sr">Carregando histórico</span></td></tr>'.repeat(4);
  try{
    for(let offset=0;;){
      let query=window.MOP_SUPABASE.from('pedidos_mop').select(D.PEDIDO_FIELDS).order('criado_em',{ascending:false}).order('id',{ascending:false}).range(offset,offset+batchSize-1);
      if(signal)query=query.abortSignal(signal);
      const {data,error}=await query;
      if(!root.isConnected||signal?.aborted)return;
      if(error)throw error;
      const batch=data||[];
      if(!batch.length)break;
      all.push(...batch);offset+=batch.length;
      if(batch.length<batchSize)break;
    }
    all=[...new Map(all.map(x=>[x.id,x])).values()];
    loading=false;render();
  }catch(error){
    if(!root.isConnected||signal?.aborted)return;
    failed=true;all=[];body.replaceChildren();empty.hidden=false;empty.textContent='Não foi possível carregar o histórico. Recarregue a página.';count.textContent='Histórico indisponível';
  }finally{body.removeAttribute('aria-busy');}
};
