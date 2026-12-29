(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const client=window.MOP_SUPABASE;
  const bucket=client.storage.from('rf-documentos');
  const say=msg=>{$('notice').textContent=msg;};
  let items=[], account, sending=false, authorized=false, generation=0;
  const normalize=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/\s+/g," ").trim();
  const digits=value=>String(value??"").replace(/\D/g,"");
  function matches(item,query){
    const q=normalize(query);if(!q)return true;
    if(/^[0-9.\s-]+$/.test(q)){const d=digits(q);if(!d)return false;return [item.line,item.meta?.cpf,item.meta?.ade,item.ade].some(v=>v!=null&&digits(v).includes(d));}
    return q.split(" ").every(part=>normalize(item.meta?.nome).includes(part));
  }
  function formatCpf(cpf){return /^[0-9]{11}$/.test(cpf??"")?cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,"$1.$2.$3-$4"):"—";}
  function selectMeta(i,m){
    if(!m||m.objeto!==i.name||!/^\d{1,15}$/.test(m.ade??"")||m.ade.padStart(3,"0").slice(-3)!==i.ade)return null;
    if(m.situacao==="validado"&&m.nome&&/^\d{11}$/.test(m.cpf??""))return m;
    return {...m,nome:null,cpf:null,situacao:m.situacao==="revisao"?"revisao":"pendente"};
  }
  function parse(name){
    const m=/^rf_([a-f0-9]{20})_([0-9]{6,7})_([0-9]{3})_([0-9]{4}-[0-9]{2}-[0-9]{2})_([an])_([a-f0-9]{64})[.]zip$/.exec(name);
    if(!m)return null;
    return {name,batch:m[1],line:Number(m[2]),ade:m[3],date:m[4],warn:m[5]==='a',sha:m[6]};
  }
  async function check(blob,item){
    if(!blob.size||blob.size>26214400)throw Error('size');
    const buf=await blob.arrayBuffer();
    if(new DataView(buf).getUint32(0)!==0x504b0304)throw Error('zip');
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',buf));
    if(Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')!==item.sha)throw Error('hash');
    return new Uint8Array(buf);
  }
  function filename(item){
    return 'Reconquista_L'+item.line+'_ADE'+item.ade+'_'+item.date+'_'+item.batch.slice(0,6)+'.zip';
  }
  async function verified(item,onCheck){
    let {data,error}=await bucket.download(item.name);
    if(error||!data){
      const signed=await bucket.createSignedUrl(item.name,60);
      if(signed.error||!signed.data?.signedUrl)throw Error('storage');
      const response=await fetch(signed.data.signedUrl,{cache:'no-store',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('storage');
      data=await response.blob();
    }
    onCheck?.();
    return {data,bytes:await check(data,item)};
  }
  function saveZip(blob,name){
    const a=document.createElement('a');
    const url=URL.createObjectURL(blob);
    a.href=url;
    a.download=name;
    document.body.append(a);
    try{a.click();}
    finally{setTimeout(()=>{a.remove();URL.revokeObjectURL(url);},60000);}
  }
  // ZIP clássico, sem recomprimir os ZIPs originais. Os nomes são ASCII.
  const crcTable=Uint32Array.from({length:256},(_,n)=>{
    for(let k=0;k<8;k++)n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  function archive(){
    const parts=[],directory=[];
    let offset=0,length=0;
    const now=new Date();
    const date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
    return {
      add(path,blob,bytes){
        const name=new TextEncoder().encode(path);
        if(offset+length+76+2*name.length+blob.size+22>=0xffffffff)throw Error('limit');
        let crc=-1;
        for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
        const local=new DataView(new ArrayBuffer(30+name.length));
        local.setUint32(0,0x04034b50,true);
        local.setUint16(4,20,true);
        local.setUint16(10,time,true);
        local.setUint16(12,date,true);
        local.setUint32(14,~crc,true);
        local.setUint32(18,blob.size,true);
        local.setUint32(22,blob.size,true);
        local.setUint16(26,name.length,true);
        new Uint8Array(local.buffer,30).set(name);
        const entry=new DataView(new ArrayBuffer(46+name.length));
        entry.setUint32(0,0x02014b50,true);
        entry.setUint16(4,20,true);
        new Uint8Array(entry.buffer,6,26).set(new Uint8Array(local.buffer,4,26));
        entry.setUint32(42,offset,true);
        new Uint8Array(entry.buffer,46).set(name);
        parts.push(local,blob);
        directory.push(entry);
        offset+=local.byteLength+blob.size;
        length+=entry.byteLength;
      },
      finish(){
        const end=new DataView(new ArrayBuffer(22));
        end.setUint32(0,0x06054b50,true);
        end.setUint16(8,directory.length,true);
        end.setUint16(10,directory.length,true);
        end.setUint32(12,length,true);
        end.setUint32(16,offset,true);
        return new Blob([...parts,...directory,end],{type:'application/zip'});
      }
    };
  }
  const bulk=document.createElement('button');
  bulk.type='button';
  bulk.disabled=true;
  bulk.style.cssText='display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:normal';
  bulk.innerHTML='<svg width="18" height="18" aria-hidden="true"><use href="icons.svg?v=3#download"/></svg><span>Baixar todos</span>';
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.hidden=true;
  $('refresh').after(bulk);
  $('count').before(status);
  let filtered=[],busy=false;
  function updateBulk(){
    bulk.disabled=busy||!authorized||!filtered.length;
    bulk.lastElementChild.textContent=busy?'Preparando ZIP…':
      (filtered.length===items.length?'Baixar todos':'Baixar filtrados')+' ('+filtered.length+')';
  }
  bulk.onclick=async()=>{
    if(busy||!authorized||!filtered.length)return;
    const selected=filtered.slice(),ticket=generation;
    busy=true;
    updateBulk();
    status.hidden=false;
    let item;
    try{
      if(selected.length>=65535)throw Error('limit');
      const zip=archive();
      for(const [index,current] of selected.entries()){
        item=current;
        if(!authorized||ticket!==generation)return;
        status.textContent='Validando arquivo '+(index+1)+' de '+selected.length+'…';
        const {data,bytes}=await verified(item);
        if(!authorized||ticket!==generation)return;
        zip.add('Lote_'+item.batch+'/'+(index+1)+'_'+filename(item),data,bytes);
      }
      saveZip(zip.finish(),'Reconquista_'+selected.length+'_arquivos.zip');
      status.textContent='Download solicitado com '+selected.length+' arquivo(s). Confira os downloads do navegador.';
    }catch(e){
      status.textContent=e.message==='limit'?'O pacote excede o limite do ZIP. Filtre por lote ou data e tente novamente.':
        'Não foi possível gerar o ZIP'+(item?' (lote '+item.batch.slice(0,8)+', linha '+item.line+')':'')+'. Nenhum pacote parcial foi baixado. Confira a conexão e tente novamente.';
    }finally{busy=false;updateBulk();}
  };
  async function download(item,btn){
    btn.disabled=true;
    btn.setAttribute('aria-busy','true');
    const label=btn.querySelector('span');
    label.textContent='Validando…';
    let stage='storage';
    try {
      const {data}=await verified(item,()=>{stage='integrity';});
      stage='browser';
      saveZip(new Blob([data],{type:'application/zip'}),filename(item));
      say('Download solicitado para a linha '+item.line+'. Confira os downloads do navegador.');
    } catch(e){
      const reason=stage==='storage'?'Falha ao obter o arquivo. Confira a sessão e a conexão.':stage==='integrity'?({size:'Tamanho inválido.',zip:'Formato ZIP inválido.',hash:'Assinatura SHA-256 divergente.'}[e.message]||'Não foi possível verificar a integridade.'):'O navegador não iniciou o download.';
      say('Linha '+item.line+': '+reason);
      label.textContent='Tentar novamente';
    } finally{
      btn.disabled=false;
      btn.removeAttribute('aria-busy');
      if(label.textContent==='Validando…')label.textContent='ZIP';
    }
  }
  let page=1;
  function render(){
    const q=$('query').value.trim(),day=$('day').value;
    const chosen=$('batch').value;
    const rows=items.filter(i=>(!chosen||i.batch===chosen)&&(!day||day===i.date)&&
      (!$('warning').checked||i.warn)&&matches(i,q));
    filtered=rows;
    updateBulk();
    $('rows').replaceChildren();
    const current=items.filter(i=>!chosen||i.batch===chosen);
    $('lots').textContent=new Set(items.map(i=>i.batch)).size;
    $('zips').textContent=current.length;
    $('alerts').textContent=current.filter(i=>i.warn).length;
    const total=Math.max(1,Math.ceil(rows.length/25));
    page=Math.max(1,Math.min(page,total));
    const offset=(page-1)*25;
    $('pages').hidden=total===1;
    $('page').textContent=page+' de '+total;
    $('prev').disabled=page===1;
    $('next').disabled=page===total;
    $('empty').hidden=!!rows.length;
    $('emptyTitle').textContent=items.length?'Nenhum resultado':'Aguardando a primeira publicação';
    $('emptyText').textContent=items.length?'Limpe os filtros ou selecione outro lote.':'Assim que o robô publicar um ZIP, ele aparecerá aqui.';
    document.querySelector('#rf .scroll').hidden=!rows.length;
    $('count').textContent=rows.length?(offset+1)+'–'+Math.min(offset+25,rows.length)+' de '+rows.length+' arquivos':'';
    for(const i of rows.sort((a,b)=>a.line-b.line).slice(offset,offset+25)){
      const tr=document.createElement('tr');
      function cell(txt,label){const td=document.createElement('td');td.textContent=txt;if(label)td.dataset.label=label;tr.append(td);return td;}
      cell(i.line,'Linha');
      cell(i.meta?.nome??'Aguardando conferência','Cliente').classList.add('rf-client');
      cell(formatCpf(i.meta?.cpf),'CPF');
      cell(i.meta?.ade??('Final '+i.ade),'ADE');
      cell(i.date.split('-').reverse().join('/'),'Promessa');
      const status=cell('','Conferência');status.className='rf-status';
      const tag=document.createElement('span');
      const state=i.meta?.situacao;
      tag.className=state==='validado'?'tag':state==='revisao'?'tag review':'tag pending';
      tag.textContent=state==='validado'?'Identidade validada':state==='revisao'?'Revisão necessária':'Pendente';
      status.append(tag);
      if(i.warn){const warning=document.createElement('span');warning.className='tag warn';warning.textContent='Aviso de ADE';status.append(warning);}

      const btn=document.createElement('button');
      btn.className='rf-download secondary';
      btn.innerHTML='<svg width="18" height="18" aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex:none"><use href="icons.svg?v=3#download"/></svg><span>ZIP</span>';
      btn.style.cssText='display:inline-flex;align-items:center;justify-content:center;gap:8px;background:transparent;border-color:transparent;min-width:64px';
      btn.setAttribute('aria-label','Baixar ZIP da linha '+i.line);
      btn.onclick=()=>download(i,btn);cell('','Arquivo').append(btn);$('rows').append(tr);
    }
  }
  async function list(prefer){
    const ticketAtStart=generation;
    const next=[];
    for(let offset=0;;offset+=100){
      const {data,error}=await bucket.list('',{limit:100,offset,sortBy:{column:'name',order:'asc'}});
      if(error)throw error;
      for(const f of data){
        const i=parse(f.name);
        if(i)next.push({...i,created:f.created_at});
      }
      if(data.length<100)break;
    }
    $('sync').textContent='Atualizado às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    const ticket=ticketAtStart;
    const byName=new Map();
    let metadataOk=true;
    // Separate read: failure must not disable RF4 downloads or retain stale identity data.
    try{
      for(let offset=0;;offset+=200){
        const {data,error}=await client.from('rf_metadados').select('objeto,ade,nome,cpf,situacao').order('objeto').range(offset,offset+199);
        if(error||!Array.isArray(data))throw Error('metadata');
        for(const m of data)byName.set(m.objeto,m);
        if(data.length<200)break;
      }
    }catch{metadataOk=false;byName.clear();}
    if(!authorized||generation!==ticket)return;
    for(const i of next)i.meta=selectMeta(i,byName.get(i.name));
    const pending=next.filter(i=>i.meta?.situacao!=='validado').length;
    $('metadataNotice').hidden=metadataOk&&!pending;
    $('metadataNotice').textContent=!metadataOk?'Metadados temporariamente indisponíveis. Os ZIPs continuam disponíveis.':pending+' documento(s) aguardando conferência de identidade. Nenhum nome ou CPF não validado é exibido.';
    items=next.sort((a,b)=>String(b.created).localeCompare(String(a.created)));
    const sel=$('batch'),prev=prefer||sel.value;
    sel.replaceChildren();
    const seen=new Set();
    if(items.length)sel.add(new Option('Todos os lotes',''));
    for(const i of items)if(!seen.has(i.batch)){
      seen.add(i.batch);
      sel.add(new Option(new Date(i.created).toLocaleDateString('pt-BR')+' · '+i.batch.slice(0,8),i.batch));
    }
    if(!seen.size)sel.add(new Option('Sem lotes',''));
    sel.disabled=!seen.size;
    if(seen.has(prev)||(!prev&&items.length))sel.value=prev;
    render();
  }
  async function refresh(auto=false){
    if(!authorized||sending||$('refresh').disabled)return;
    $('refresh').disabled=true;
    try{await list();if(auto!==true)say('');}
    catch{items=[];$('batch').replaceChildren();$('sync').textContent='Sem atualização';render();$('empty').hidden=true;say('Falha ao consultar documentos. Confira sua sessão e tente atualizar.');}
    finally{$('refresh').disabled=false;}
  }
  function selection(){
    const files=Array.from($('files').files);
    const parsed=files.map(f=>parse(f.name));
    const valid=files.length&&parsed.every(i=>i&&i.batch===parsed[0].batch)&&
      new Set(parsed.map(i=>i.line)).size===files.length;
    $('send').disabled=!valid||sending;
    $('selection').textContent=valid?files.length+' ZIP(s) • Lote '+parsed[0].batch.slice(0,8):
      files.length?'Selecione somente os ZIPs originais de um mesmo lote, sem linhas repetidas.':'';
    return valid?files:[];
  }
  async function publish(){
    if(sending)return;
    const files=selection();
    if(!files.length)return;
    sending=true;
    for(const id of ['send','files','refresh'])$(id).disabled=true;
    const progress=$('progress');
    progress.max=files.length;progress.value=0;progress.hidden=false;
    const batch=parse(files[0].name).batch;
    let added=0,reused=0,problem='';
    try{
      await list(batch);
      const known=new Map(items.filter(i=>i.batch===batch).map(i=>[i.line,i.name]));
      for(const f of files){
        const item=parse(f.name);
        if(known.has(item.line)&&known.get(item.line)!==item.name){
          problem='A linha '+item.line+' já tem outro arquivo. Nenhum documento foi substituído.';break;
        }
        if(known.has(item.line))reused++;
        else{
          say('Publicando linha '+item.line+'…');
          await check(f,item);
          const {error}=await bucket.upload(item.name,f.slice(0,f.size,'application/zip'),{contentType:'application/zip',upsert:false,cacheControl:'0'});
          if(error)throw error;
          added++;
        }
        progress.value=added+reused;
      }
    }catch{problem='Envio interrompido. Confira os ZIPs, o acesso e a conexão. Selecione o mesmo lote para retomar.';}
    finally{
      try{await list(batch);}catch{problem+=' Atualize a lista para conferir.';}
      say(added+' publicado(s) • '+reused+' já disponível(is) • '+(files.length-added-reused)+' pendente(s). '+problem);
      sending=false;
      $('files').disabled=$('refresh').disabled=false;
      selection();
    }
  }
  async function start(){
    const {data,error}=await client.auth.getUser();
    if(error||!data.user){location.replace('index.html?destino=reconquista');return;}
    account=data.user.id;
    window.MOP_SHELL.setUser(data.user);
    const crumb=document.getElementById('mopBreadcrumb');
    if(crumb)crumb.textContent='Início › Reconquista Fácil';
    client.auth.onAuthStateChange((event,s)=>{
      if(event==='SIGNED_OUT'||(s&&s.user.id!==account)){
        authorized=false;generation++;$('private').hidden=true;items=[];$('rows').replaceChildren();location.replace('index.html');
      }
    });
    const result=await client.from('rf_acessos').select('publicar').maybeSingle();
    if(result.error)throw result.error;
    if(!result.data){say('Esta conta não tem acesso ao Reconquista Fácil.');return;}
    authorized=true;
    $('private').hidden=false;
    for(const id of ['batch','day','query','warning'])$(id).oninput=()=>{page=1;render();};
    $('prev').onclick=()=>{page--;render();};
    $('next').onclick=()=>{page++;render();};
    $('clear').onclick=()=>{page=1;$('batch').value='';$('query').value=$('day').value='';$('warning').checked=false;render();};
    setInterval(()=>{if(!document.hidden&&!$('private').hidden)refresh(true);},30000);
    $('refresh').onclick=refresh;
    if(result.data.publicar){
      $('publisher').hidden=false;$('files').onchange=selection;$('send').onclick=publish;
    }
    await refresh();
  }
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  start().catch(()=>{document.documentElement.classList.remove('mop-shell-loading');say('Não foi possível confirmar o acesso. Reabra o site.');});
})();
