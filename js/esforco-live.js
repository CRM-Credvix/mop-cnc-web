/* PULSE: authenticated, read-only official data; all source strings escaped. */
(() => {
'use strict';
const M=window.PulseModel,T=window.PulseTemporal,$=id=>document.getElementById(id),client=window.MOP_SUPABASE;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number.isFinite(n)?n.toLocaleString('pt-BR'):'—',pct=(a,b)=>{const p=M.ratio(a,b);return p===null?'—':p.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';};
const labels={normal:'—',zero:'Sem acion.',none:'Sem prop.',review:'Revisar redução',gap:'Sem comparação / lacuna'};
const COORD_EMAILS=new Set(['marielen@credvix.com','daiellysilva@credvix.com','mfernanda@credvix.com']);
let scopeCodes=null;
let snaps=[],k=0,mode='month',metric=0,selected=null,busy=false,revision=0,authorized=false,failed=false,checked=null,choice='month',customStart='',customEnd='',temporal=null,temporalMeta=null,pendingPeriod=null;
function wipe(){temporalMeta=null;snaps=[];selected=null;k=0;['strip','scope','globalRatios','signalCount','pulsebar','matrixHead','matrixBody','detailIntro','detailSignal','detailRatios','detailVolumes','consultBody','periodFooter','publication','notice','rowsCount','windowDescription','legendMax'].forEach(id=>{$(id).textContent='';});$('dashboard').hidden=true;$('notice').hidden=true;$('temporalStatus').textContent='';}
function deny(msg){scopeCodes=null;revision++;pendingPeriod=null;authorized=false;wipe();$('main').hidden=true;$('pulseAccess').hidden=false;$('pulseAccess').querySelector('h1').textContent='Acesso ao PULSE';$('pulseAccessMessage').textContent=msg;}
function status(title,msg){$('dashboard').hidden=true;$('statebox').hidden=false;$('statebox').replaceChildren();const h=document.createElement('h2'),p=document.createElement('p');h.textContent=title;p.textContent=msg;$('statebox').append(h,p);}
function ok(){ $('pulseAccess').hidden=true;$('main').hidden=false;authorized=true;}
function selectRows(){const s=snaps[k],q=M.norm($('query').value),f=$('signalFilter').value,sort=$('sort').value;
 const arr=[...s.stores.values()].filter(x=>M.norm(x.code+' '+x.name).includes(q)&&(f==='all'||M.signal(snaps,k,x.code)===f));
 const score=x=>{const d=M.values(snaps,k,mode,x.code);return sort==='props'||sort==='fewest_props'?d[5]:sort==='calls'||sort==='fewest_calls'?d[0]:M.ratio(d[3],d[0]);};
 arr.sort((a,b)=>{if(sort==='name')return a.code.localeCompare(b.code,'pt-BR',{numeric:true});if(['fewest_calls','fewest_props','lowest_rate'].includes(sort)){const x=score(a),y=score(b),valid=n=>Number.isFinite(n)&&n>=0;return (valid(x)?x:Infinity)-(valid(y)?y:Infinity)||a.code.localeCompare(b.code);}return (score(b)??-Infinity)-(score(a)??-Infinity)||a.code.localeCompare(b.code);});return arr;}
function cell(n,max){return '<span class="cell '+(n===null?'missing':n<0?'negative':n===0?'h0':'h'+Math.max(1,Math.min(4,Math.ceil(n/(max||1)*4))))+'" title="'+(n===null?'Sem comparação':n<0?'Redução observada; revisar':'Valor observado')+'">'+fmt(n)+'</span>';}
function reveal(){const sc=document.querySelector('.scroll'),th=$('matrixHead').querySelector('.activecol'),unit=$('matrixHead').querySelector('.unit');if(sc&&th&&unit&&sc.scrollWidth>sc.clientWidth)sc.scrollLeft=Math.max(0,th.offsetLeft-unit.offsetWidth-8);}
function render(){
 if(!authorized||!snaps.length)return;
 const isTemporal=!!temporal,active=snaps.at(-1),s=snaps[k],iv=M.interval(snaps,k),rows=selectRows(),codes=rows.map(x=>x.code),all=rows.length===s.stores.size;
 const whole=all&&!scopeCodes;
 const d=M.aggregate(snaps,k,mode,codes,whole),prev=M.aggregate(snaps,k,'window',codes,whole);
 const valueMode=isTemporal?'month':'window';
 const age=Math.max(0,Math.floor((Date.now()-Date.parse(active.published))/60000));
 $('publication').innerHTML='<strong>Último lote oficial · '+esc(M.stamp(active.published))+' BRT</strong><span>Há '+fmt(age)+' min · '+(failed?'falha na atualização':'consulta '+esc(checked?M.stamp(checked):'—'))+'</span><span>Agenda 30 min prevista, não confirmada</span>';
 $('notice').hidden=!failed&&age<=45;
 $('notice').textContent=failed?'Falha de atualização; exibindo o último lote válido em memória.':age>45?'Última publicação há mais de 45 minutos. O horário da coleta e o agendamento devem ser verificados.':'';
 if(isTemporal){
  $('publication').textContent='Consulta direta ao DNA · '+M.stamp(active.published)+' BRT';
  $('notice').hidden=!failed&&!(s.end===T.today()&&age>45);
  $('notice').textContent=failed?'Falha de atualização; última coleta válida deste período em memória.':'Coleta de hoje há mais de 45 minutos.';
  $('temporalStatus').textContent='Período consultado: '+M.dateLabel(s.start)+' a '+M.dateLabel(s.end)+(temporalMeta.missing.length?' · Cobertura parcial · ausentes: '+temporalMeta.missing.join(', '):' · Cobertura completa ('+temporalMeta.scope+' lojas)');
 }else $('temporalStatus').textContent='Modo mensal ao vivo'+(scopeCodes&&scopeCodes.some(c=>!s.stores.has(c))?' · Cobertura parcial · ausentes: '+scopeCodes.filter(c=>!s.stores.has(c)).join(', '):'');
 $('matrix-title').textContent=isTemporal?'Matriz do período':'Matriz de ritmo';
 $('matrixSubtitle').textContent=isTemporal?'Valores da consulta direta · sem soma entre dias':'Variação observada · últimas 22 publicações da competência · lacunas sinalizadas';
 $('matrixCaption').textContent=isTemporal?'Indicadores observados diretamente no período selecionado.':'Indicadores por loja e janela. Os valores são diferenças entre snapshots; as células exibem números além da intensidade de cor.';
 $('legendUnit').textContent=isTemporal?'por loja / período':'por loja / janela';
 $('pulsebar').hidden=isTemporal;$('signalFilter').disabled=isTemporal;$('signalFilter').previousElementSibling.textContent=isTemporal?'Sinal (somente janela)':'Sinal na janela';
 $('monthMode').textContent=isTemporal?'Período consultado':'Mês acumulado';
 $('statebox').hidden=true;$('dashboard').hidden=false;
 $('windowMode').disabled=isTemporal||!iv.ok;$('windowMode').setAttribute('aria-pressed',mode==='window');$('monthMode').setAttribute('aria-pressed',mode==='month');
 $('periodFooter').textContent=M.dateLabel(s.start)+' a '+M.dateLabel(s.end);
 $('strip').innerHTML=M.names.map((n,i)=>'<div class="metric '+(i===5?'output':'')+'"><span class="name">'+n+'</span><strong class="value">'+fmt(d[i])+'</strong><span class="change">'+(isTemporal?'Consulta direta ao DNA':mode==='month'&&prev[i]!==null?'<b>'+(prev[i]>0?'+':'')+fmt(prev[i])+'</b> vs lote anterior'+(prev[i]<0?' · revisar':''):mode==='window'?'Diferença entre publicações':'Sem comparação anterior')+'</span></div>').join('');
 const count=rows.reduce((n,x)=>n+(s.people.get(x.code)?.size||0),0);
 $('scope').textContent=rows.length+' / '+(scopeCodes?scopeCodes.length:isTemporal?temporalMeta.scope:s.stores.size)+' lojas · '+count+' registros de consultores · '+(scopeCodes?'Soma das lojas autorizadas observadas':all?'TOTAL_GERAL oficial':'Soma das lojas filtradas');
 $('globalRatios').innerHTML='CPC/A* <b>'+pct(d[3],d[0])+'</b> · Prop./agend.* <b>'+pct(d[5],d[4])+'</b>';
 $('signalCount').textContent=isTemporal?Object.keys(temporalMeta.discrepancies).length+' lojas com divergências observadas':rows.filter(x=>M.signal(snaps,k,x.code)==='none').length+' acionaram sem propostas · '+rows.filter(x=>M.signal(snaps,k,x.code)==='review').length+' revisões · '+rows.filter(x=>M.signal(snaps,k,x.code)==='gap').length+' sem comparação / lacuna';
 const trend=snaps.map((_,i)=>M.aggregate(snaps,i,valueMode,codes,whole)[metric]),maxT=Math.max(1,...trend.filter(n=>n!==null&&n>0));
 $('pulsebar').innerHTML=snaps.map((x,i)=>{const j=M.interval(snaps,i),v=trend[i];return '<button type="button" data-window="'+i+'" aria-pressed="'+(k===i)+'" title="'+esc(j.reason||('Intervalo '+fmt(Math.round(j.minutes))+' min'))+'"><span class="num">'+fmt(v)+'</span><span class="bar" style="height:'+Math.max(2,(v>0?v:0)/maxT*38)+'px"></span><span class="time">'+esc(M.stamp(x.published))+'</span></button>';}).join('');
 $('windowDescription').textContent=isTemporal?'Consulta direta · '+M.names[metric]:(iv.ok?'Intervalo '+fmt(Math.round(iv.minutes))+' min · '+M.stamp(snaps[k-1].published)+' → '+M.stamp(s.published)+(iv.reason?' · '+iv.reason:''):iv.reason)+' · '+M.names[metric];
 const max=Math.max(0,...rows.flatMap(x=>snaps.map((_,i)=>M.values(snaps,i,valueMode,x.code)[metric])).filter(n=>n!==null&&n>0));
 $('legendMax').textContent=fmt(max);
 $('matrixHead').innerHTML='<tr><th scope="col" class="unit">Loja / código</th>'+snaps.map((x,i)=>'<th scope="col" class="'+(i===k?'activecol':'')+'" title="'+esc(isTemporal?'Consulta direta ao DNA':M.interval(snaps,i).reason)+'">'+esc(isTemporal?M.dateLabel(x.start)+(x.start===x.end?'':' a '+M.dateLabel(x.end)):M.stamp(x.published))+'</th>').join('')+'<th scope="col">Acion.</th><th scope="col">CPC</th><th scope="col">Prop.</th><th scope="col">CPC/A*</th><th scope="col">Sinal</th></tr>';
 if(!rows.some(x=>x.code===selected))selected=rows[0]?.code??null;
 $('matrixBody').innerHTML=rows.length?rows.map((x,index)=>{const v=M.values(snaps,k,mode,x.code);return '<tr class="'+(x.code===selected?'selected':'')+'"><th scope="row" class="unit"><button type="button" data-store-index="'+index+'" aria-pressed="'+(x.code===selected)+'"><span>'+esc(x.name)+'</span><small>'+esc(x.code)+' <svg width="12" height="12" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#chevron-right"/></svg></small></button></th>'+snaps.map((_,i)=>'<td class="hot '+(i===k?'activecol':'')+'">'+cell(M.values(snaps,i,valueMode,x.code)[metric],max)+'</td>').join('')+'<td>'+fmt(v[0])+'</td><td>'+fmt(v[3])+'</td><td>'+fmt(v[5])+'</td><td>'+pct(v[3],v[0])+'</td><td class="flag">'+(isTemporal?(Object.hasOwn(temporalMeta.discrepancies,x.code)?'Divergência observada':'—'):labels[M.signal(snaps,k,x.code)])+'</td></tr>';}).join(''):'<tr><td colspan="'+(snaps.length+6)+'">Nenhuma loja encontrada.</td></tr>';
 $('rowsCount').textContent=rows.length+(isTemporal?' lojas observadas · ausentes não equivalem a zero.':' lojas · mapa de diferenças entre publicações; resumo e detalhe seguem o período selecionado.');
 detail(s.stores.get(selected));
}
function detail(x){if(!x){$('detailIntro').textContent='Nenhuma loja selecionada';['detailSignal','detailRatios','detailVolumes','consultBody'].forEach(id=>$(id).textContent='');return;}
 const s=snaps[k],p=s.people.get(x.code)||new Map(),v=M.values(snaps,k,mode,x.code),sig=M.signal(snaps,k,x.code);
 $('detailIntro').innerHTML='<p class="eyebrow">Investigação / '+esc(x.code)+'</p><h2>'+esc(x.name)+'</h2><p class="context">'+p.size+' registros de consultores · '+esc(M.dateLabel(s.start)+' a '+M.dateLabel(s.end))+'</p>';
 $('detailSignal').textContent=temporal?(Object.hasOwn(temporalMeta.discrepancies,x.code)?'Divergência observada entre loja e consultores; níveis preservados.':'Sem divergência registrada nesta coleta.'):labels[sig]==='—'?'Sem sinal prioritário':labels[sig]+'. Sinal observacional, não diagnóstico individual.';
 $('detailRatios').innerHTML=[['CPC / acionamentos',v[3],v[0]],['Propostas / agend.',v[5],v[4]]].map(([n,a,b])=>'<div class="ratio"><label>'+n+'*</label><strong class="number">'+pct(a,b)+'</strong><span class="small">Relação exploratória</span></div>').join('');
 const max=Math.max(1,...v.filter(n=>n!==null&&n>0));
 $('detailVolumes').innerHTML=M.names.map((n,i)=>'<div class="volume-row"><span>'+n+'</span><b>'+fmt(v[i])+'</b><div class="track" aria-hidden="true"><i style="width:'+Math.max(0,v[i]||0)/max*100+'%"></i></div></div>').join('');
 $('consultBody').innerHTML=[...p.entries()].sort((a,b)=>a[1].name.localeCompare(b[1].name,'pt-BR')).map(([key,c])=>'<tr><th scope="row">'+esc(c.name)+'</th>'+M.values(snaps,k,mode,x.code,key).map(n=>'<td>'+fmt(n)+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="7">Sem registros</td></tr>';
}
async function query(q){const r=await q;if(r.error){const e=Error('Consulta não concluída');e.denied=[401,403].includes(r.status)||['42501','PGRST301','PGRST302'].includes(r.error.code);throw e;}return r.data;}
async function refresh(){
 if(busy)return;busy=true;const id=++revision;$('refresh').disabled=true;$('applyPeriod').disabled=true;
 try{const requested=T.range(choice,customStart,customEnd);if(JSON.stringify(requested)!==JSON.stringify(temporal)){wipe();temporal=requested;mode='month';}}catch(e){wipe();status('Período inválido',e.message);busy=false;$('refresh').disabled=false;$('applyPeriod').disabled=false;return;}
 try{
  const u=await client.auth.getUser();if(id!==revision)return;
  const email=String(u.data?.user?.email||'').trim().toLowerCase(),coordinator=COORD_EMAILS.has(email);
  const commercial=u.data?.user?.app_metadata?.hub_scope==='commercial_read';
  if(u.error||!u.data?.user||(!commercial&&!coordinator&&!['crm@credvix.com','gerencia@credvix.com','operacional@credvix.com'].includes(email))){deny('Acesso restrito às contas autorizadas.');return;}
  if(commercial&&!document.getElementById('commercialExit')){
    const home=document.querySelector('.top .brand');
    home.href='reconquista.html';
    home.setAttribute('aria-label','Reconquista Fácil');
    const link=document.createElement('a');
    link.href='reconquista.html';link.textContent='Reconquista Fácil';link.style.color='inherit';
    document.querySelector('.top nav span').replaceWith(link);
    const exit=document.createElement('button');
    exit.id='commercialExit';exit.textContent='Sair';
    exit.onclick=async()=>{await client.auth.signOut({scope:'local'});location.replace('index.html');};
    document.querySelector('.head-actions').append(exit);
  }
  if(coordinator){
   const requested=temporal;
   const panel=await query(client.rpc('pulse_coordinator_panel',{p_kind:requested?.kind??null,p_start:requested?.start??null,p_end:requested?.end??null}));if(id!==revision)return;
   if(!Array.isArray(panel?.scope)||!panel.scope.length||panel.scope.some(c=>typeof c!=='string')||new Set(panel.scope).size!==panel.scope.length)throw Error('Escopo inválido');
   if(scopeCodes&&JSON.stringify(scopeCodes)!==JSON.stringify(panel.scope))wipe();
   scopeCodes=panel.scope;ok();
   if(requested){
    if(!panel.temporal){wipe();$('temporalStatus').textContent='Período sem coleta disponível';status('Período ainda não coletado','Nenhuma coleta acessível para suas lojas nestas datas.');return;}
    const result=T.adapt(panel.temporal,requested,M,scopeCodes);snaps=[result.snap];temporalMeta=result.meta;k=0;mode='month';checked=new Date().toISOString();failed=false;render();return;
   }
   if(!panel.active||!panel.snapshots?.length){wipe();status('Nenhuma publicação acessível','Não há publicação para suas lojas.');return;}
   const next=M.build(panel.snapshots,panel.active);
   if(next.some(s=>[...s.stores.keys()].some(c=>!scopeCodes.includes(c))))throw Error('Escopo incompatível');
   const old=snaps[k]?.id,wasLatest=k===snaps.length-1;snaps=next;k=wasLatest||!old?snaps.length-1:Math.max(0,snaps.findIndex(s=>s.id===old));if(k===0&&old&&snaps[0].id!==old)k=snaps.length-1;
   if(!M.interval(snaps,k).ok)mode='month';checked=new Date().toISOString();failed=false;render();reveal();return;
  }
  scopeCodes=null;ok();if(!snaps.length)status('Carregando indicadores','Consultando a publicação oficial.');
  const ptr=await query(client.from('pulse_active').select('run_id').eq('singleton',true).maybeSingle());if(id!==revision)return;
  if(!ptr){wipe();status('Nenhuma publicação acessível','Acesso de leitura não liberado ou nenhum lote publicado.');return;}
  if(temporal){
   const requested=temporal;
   const data=await query(client.from('pulse_temporal_latest').select('run_id,kind,start_date,end_date,observed_until,payload').eq('kind',requested.kind).eq('start_date',requested.start).eq('end_date',requested.end).maybeSingle());if(id!==revision)return;
   if(!data){wipe();$('publication').textContent='Consulta temporal · '+M.dateLabel(requested.start)+' a '+M.dateLabel(requested.end);$('temporalStatus').textContent='Período sem coleta disponível';status('Período ainda não coletado','Não há consulta direta publicada para estas datas. Nenhum valor foi estimado.');return;}
   const result=T.adapt(data,requested,M);snaps=[result.snap];temporalMeta=result.meta;k=0;mode='month';checked=new Date().toISOString();failed=false;render();return;
  }
  const anchor=await query(client.from('pulse_snapshots').select('run_id,start_date,published_at').eq('run_id',ptr.run_id).maybeSingle());if(id!==revision)return;
  if(!anchor){wipe();status('Publicação indisponível','Não foi possível ler o lote ativo.');return;}
  const data=await query(client.from('pulse_snapshots').select('run_id,published_at,start_date,end_date,row_count,store_count,consultant_count,rows').eq('start_date',anchor.start_date).eq('visible',true).lte('published_at',anchor.published_at).order('published_at',{ascending:false}).order('run_id',{ascending:false}).limit(22));
  const ptr2=await query(client.from('pulse_active').select('run_id').eq('singleton',true).maybeSingle());
  if(id!==revision)return;
  if(!ptr2){wipe();status('Acesso indisponível','Nenhuma publicação acessível.');return;}
  if(ptr2.run_id!==ptr.run_id)throw Error('Publicação alterada durante consulta; atualize novamente');
  const next=M.build(data,ptr.run_id),old=snaps[k]?.id,wasLatest=k===snaps.length-1;snaps=next;k=wasLatest||!old?snaps.length-1:Math.max(0,snaps.findIndex(s=>s.id===old));if(k===0&&old&&snaps[0].id!==old)k=snaps.length-1;
  if(!M.interval(snaps,k).ok)mode='month';checked=new Date().toISOString();failed=false;render();reveal();
 }catch(e){if(id!==revision)return;if(e.denied||!authorized){deny('Não foi possível validar o acesso. Entre novamente no HUB.');return;}failed=true;if(scopeCodes){wipe();status('Falha ao consultar publicação','Atualize os dados para validar novamente suas lojas.');}else if(snaps.length)render();else status('Falha ao consultar publicação','Use Atualizar dados para tentar novamente. Nenhum valor fictício será exibido.');}
 finally{busy=false;$('refresh').disabled=false;$('applyPeriod').disabled=false;if(pendingPeriod){const next=pendingPeriod;pendingPeriod=null;activatePeriod(next);}}
}
const choiceInput=$('periodChoice'),startInput=$('periodStart'),endInput=$('periodEnd');
function fields(){const custom=choiceInput.value==='custom';$('startField').hidden=!custom;$('endField').hidden=!custom;$('applyPeriod').hidden=!custom;startInput.max=endInput.max=T.today();if(!startInput.value)startInput.value=T.today();if(!endInput.value)endInput.value=T.today();}
function activatePeriod(next){
 if(busy){pendingPeriod=next;revision++;wipe();status('Consultando período','Buscando a consulta exata publicada.');return;}
 choice=next.choice;customStart=next.start;customEnd=next.end;mode='month';$('signalFilter').value='all';wipe();status('Consultando período','Buscando a consulta exata publicada.');refresh();
}
function requestPeriod(){
 const next={choice:choiceInput.value,start:startInput.value,end:endInput.value};
 try{T.range(next.choice,next.start,next.end);}catch(e){$('temporalStatus').textContent=e.message;return;}
 activatePeriod(next);
}
choiceInput.onchange=()=>{fields();if(choiceInput.value!=='custom')requestPeriod();};fields();
$('applyPeriod').onclick=()=>{if(choiceInput.value==='custom')requestPeriod();};
$('measure').innerHTML=M.names.map((n,i)=>'<option value="'+i+'">'+n+'</option>').join('');
$('measure').onchange=e=>{metric=+e.target.value;render();};$('query').oninput=render;$('signalFilter').onchange=render;$('sort').onchange=render;
$('monthMode').onclick=()=>{mode='month';render();};$('windowMode').onclick=()=>{if(!temporal&&M.interval(snaps,k).ok){mode='window';render();}};
$('clear').onclick=()=>{$('query').value='';$('signalFilter').value='all';$('sort').value='name';selected=null;render();};
$('refresh').onclick=refresh;
$('pulsebar').addEventListener('click',e=>{const b=e.target.closest('[data-window]');if(b){k=+b.dataset.window;if(!M.interval(snaps,k).ok)mode='month';render();reveal();$('pulsebar').querySelector('[data-window="'+k+'"]')?.focus({preventScroll:true});}});
$('matrixBody').addEventListener('click',e=>{const b=e.target.closest('[data-store-index]');if(b){selected=selectRows()[+b.dataset.storeIndex]?.code;render();$('matrixBody').querySelector('[data-store-index="'+b.dataset.storeIndex+'"]')?.focus({preventScroll:true});}});
function theme(){const dark=document.documentElement.dataset.theme==='dark';$('theme').setAttribute('aria-pressed',String(dark));$('theme').textContent=dark?'Tema claro':'Tema escuro';}
$('theme').onclick=()=>window.MOPTheme.setPreference(document.documentElement.dataset.theme==='dark'?'light':'dark');new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});theme();
client?.auth.onAuthStateChange?.(event=>{if(event==='SIGNED_OUT')deny('Sessão encerrada.');if(event==='USER_UPDATED'){deny('Verificando nova identidade.');setTimeout(refresh,0);}});
window.addEventListener('resize',reveal);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&authorized)refresh();});
setInterval(()=>{if(!document.hidden&&authorized)refresh();},60000);refresh();
})();
