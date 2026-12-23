(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const client=window.MOP_SUPABASE;
  const bucket=client.storage.from('rf-documentos');
  const say=msg=>{$('notice').textContent=msg;};
  let items=[], account, sending=false;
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
  }
  async function download(item,btn){
    btn.disabled=true;
    try {
      const {data,error}=await bucket.download(item.name);
      if(error)throw error;
      await check(data,item);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(data);
      a.download='Reconquista_L'+item.line+'_ADE'+item.ade+'_'+item.date+'_'+item.batch.slice(0,6)+'.zip';
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      say('Download iniciado para a linha '+item.line+'. Confira os documentos no ZIP.');
    } catch {say('Não foi possível validar o download. Atualize a lista e confira seu acesso.');}
    finally{btn.disabled=false;}
  }
  function render(){
    const q=$('query').value.trim(),day=$('day').value;
    const rows=items.filter(i=>i.batch===$('batch').value&&(!day||day===i.date)&&
      (!$('warning').checked||i.warn)&&(!q||String(i.line)===q||i.ade.endsWith(q)));
    $('rows').replaceChildren();
    $('count').textContent=rows.length?rows.length+' arquivo(s) • '+rows.filter(i=>i.warn).length+' com aviso de ADE':
      items.length?'Nenhum resultado para estes filtros.':'Nenhum documento publicado.';
    for(const i of rows.sort((a,b)=>a.line-b.line)){
      const tr=document.createElement('tr');
      function cell(txt){const td=document.createElement('td');td.textContent=txt;tr.append(td);return td;}
      cell(i.line);cell(i.ade);cell(i.date.split('-').reverse().join('/'));
      const tag=document.createElement('span');tag.className=i.warn?'tag warn':'tag';
      tag.textContent=i.warn?'Aviso de ADE':'Disponível';cell('').append(tag);
      const btn=document.createElement('button');
      btn.textContent='Baixar ZIP';btn.setAttribute('aria-label','Baixar ZIP da linha '+i.line);
      btn.onclick=()=>download(i,btn);cell('').append(btn);$('rows').append(tr);
    }
  }
  async function list(prefer){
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
    items=next.sort((a,b)=>String(b.created).localeCompare(String(a.created)));
    const sel=$('batch'),prev=prefer||sel.value;
    sel.replaceChildren();
    const seen=new Set();
    for(const i of items)if(!seen.has(i.batch)){
      seen.add(i.batch);
      sel.add(new Option(new Date(i.created).toLocaleDateString('pt-BR')+' · '+i.batch.slice(0,8),i.batch));
    }
    if(seen.has(prev))sel.value=prev;
    render();
  }
  async function refresh(){
    $('refresh').disabled=true;
    try{await list();say('Área privada. Mantenha os arquivos em local protegido.');}
    catch{items=[];render();say('Falha ao consultar documentos. Confira sua sessão e tente atualizar.');}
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
    if(error||!data.user){location.replace('index.html');return;}
    account=data.user.id;
    window.MOP_SHELL.setUser(data.user);
    const crumb=document.getElementById('mopBreadcrumb');
    if(crumb)crumb.textContent='Início › Reconquista Fácil';
    client.auth.onAuthStateChange((event,s)=>{
      if(event==='SIGNED_OUT'||(s&&s.user.id!==account)){
        $('private').hidden=true;items=[];$('rows').replaceChildren();location.replace('index.html');
      }
    });
    const result=await client.from('rf_acessos').select('publicar').maybeSingle();
    if(result.error)throw result.error;
    if(!result.data){say('Esta conta não tem acesso ao Reconquista Fácil.');return;}
    $('private').hidden=false;
    for(const id of ['batch','day','query','warning'])$(id).oninput=render;
    $('refresh').onclick=refresh;
    if(result.data.publicar){
      $('publisher').hidden=false;$('files').onchange=selection;$('send').onclick=publish;
    }
    await refresh();
  }
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  start().catch(()=>{document.documentElement.classList.remove('mop-shell-loading');say('Não foi possível confirmar o acesso. Reabra o site.');});
})();
