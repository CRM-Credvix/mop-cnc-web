import { createClient } from 'npm:@supabase/supabase-js@2.57.0'

const allowedOrigin = Deno.env.get('DNA_CADASTRO_ALLOWED_ORIGIN') || ''
const allowedEmails = new Set(['crm@credvix.com','rh@credvix.com','operacional@credvix.com'])

const headers = (origin: string | null) => ({
  'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'no-store, max-age=0',
  'Pragma':'no-cache',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  ...(allowedOrigin && origin===allowedOrigin ? {'Access-Control-Allow-Origin':origin,'Vary':'Origin'} : {})
})
const reply = (status:number,data:unknown,origin:string|null) =>
  new Response(JSON.stringify(data),{status,headers:headers(origin)})

function hexBytes(value:string):Uint8Array{
  if(!/^[0-9a-f]{64}$/i.test(value)) throw new Error('CRIPTO_INVALIDA')
  return Uint8Array.from(value.match(/.{2}/g)!.map(v=>parseInt(v,16)))
}
function b64Bytes(value:string):Uint8Array{
  const raw=atob(value)
  return Uint8Array.from(raw,c=>c.charCodeAt(0))
}
async function decryptPayload(value:string):Promise<Record<string,unknown>>{
  const bytes=b64Bytes(value)
  if(bytes.length<29)throw new Error('PAYLOAD_INVALIDO')
  const key=await crypto.subtle.importKey(
    'raw',
    hexBytes(Deno.env.get('DNA_CADASTRO_AES_KEY_HEX')||''),
    'AES-GCM',
    false,
    ['decrypt']
  )
  const clear=await crypto.subtle.decrypt(
    {name:'AES-GCM',iv:bytes.slice(0,12)},
    key,
    bytes.slice(12)
  )
  const parsed=JSON.parse(new TextDecoder().decode(clear))
  if(!parsed || typeof parsed!=='object' || Array.isArray(parsed))throw new Error('PAYLOAD_INVALIDO')
  return parsed as Record<string,unknown>
}
function uuid(value:unknown):string{
  const v=String(value||'')
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)?v:''
}

Deno.serve(async req=>{
  const origin=req.headers.get('origin')
  if(origin && origin!==allowedOrigin)return reply(403,{erro:'ORIGEM_NAO_PERMITIDA'},origin)
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:headers(origin)})
  if(req.method!=='POST')return reply(405,{erro:'METODO_NAO_PERMITIDO'},origin)

  const url=Deno.env.get('SUPABASE_URL')||''
  const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||''
  const aesKey=Deno.env.get('DNA_CADASTRO_AES_KEY_HEX')||''
  if(!url||!serviceKey||!allowedOrigin||!/^[0-9a-f]{64}$/i.test(aesKey))
    return reply(503,{erro:'RECURSO_NAO_HABILITADO'},origin)

  const jwt=/^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')||'')?.[1]
  if(!jwt)return reply(401,{erro:'AUTENTICACAO_OBRIGATORIA'},origin)
  if(Number(req.headers.get('content-length')||'0')>1024)
    return reply(413,{erro:'REQUISICAO_GRANDE'},origin)

  try{
    const db=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}})
    const {data:{user},error:authError}=await db.auth.getUser(jwt)
    if(authError||!user)return reply(401,{erro:'SESSAO_INVALIDA'},origin)
    const email=(user.email||'').trim().toLowerCase()
    if(!allowedEmails.has(email))return reply(403,{erro:'ACESSO_NEGADO'},origin)

    const raw=await req.text()
    if(raw.length>1024)return reply(413,{erro:'REQUISICAO_GRANDE'},origin)
    let body:Record<string,unknown>
    try{body=JSON.parse(raw)}catch{return reply(400,{erro:'ENTRADA_INVALIDA'},origin)}
    const id=uuid(body?.id)
    if(!id)return reply(400,{erro:'ENTRADA_INVALIDA'},origin)

    const {data:pedido,error:pedidoError}=await db
      .from('dna_cadastro_solicitacoes')
      .select('solicitante_id')
      .eq('id',id)
      .maybeSingle()
    if(pedidoError)return reply(503,{erro:'DETALHE_INDISPONIVEL'},origin)
    if(!pedido)return reply(404,{erro:'PEDIDO_NAO_ENCONTRADO'},origin)

    const donoId=String(pedido.solicitante_id||'')
    const leituraRh=['rh@credvix.com','operacional@credvix.com'].includes(email)
    if(!leituraRh && donoId!==user.id)return reply(404,{erro:'PEDIDO_NAO_ENCONTRADO'},origin)

    if(body.acao==='comprovante'){
      const {data:records,error:evError}=await db.rpc('dna_cadastro_ler_comprovante',{p_id:id,p_solicitante:donoId,p_visualizar:true})
      if(evError)return reply(503,{erro:'COMPROVANTE_INDISPONIVEL'},origin)
      const rec=Array.isArray(records)?records[0]:null
      if(!rec)return reply(404,{erro:'PEDIDO_NAO_ENCONTRADO'},origin)
      if(rec.disponivel!==true||!rec.cifra_base64)return reply(200,{disponivel:false},origin)
      const bytes=b64Bytes(String(rec.cifra_base64))
      const key=await crypto.subtle.importKey('raw',hexBytes(aesKey),'AES-GCM',false,['decrypt'])
      const png=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode('dna-comprovante:'+id)},key,bytes.slice(12)))
      if(![137,80,78,71,13,10,26,10].every((v,i)=>png[i]===v))throw Error('PNG_INVALIDO')
      let str='';for(let i=0;i<png.length;i+=8192)str+=String.fromCharCode(...png.subarray(i,i+8192))
      return reply(200,{disponivel:true,png:btoa(str),criado_em:rec.criado_em},origin)
    }
    if(body.acao!==undefined)return reply(400,{erro:'ENTRADA_INVALIDA'},origin)

    const {data,error}=await db.rpc('dna_cadastro_detalhe_payload',{
      p_solicitacao:id,
      p_solicitante:donoId
    })
    if(error)return reply(503,{erro:'DETALHE_INDISPONIVEL'},origin)
    const row=Array.isArray(data)?data[0]:null
    if(!row)return reply(404,{erro:'PEDIDO_NAO_ENCONTRADO'},origin)

    const dados=await decryptPayload(String(row.cifra_base64||''))
    const lojasCodigos=Array.isArray(row.lojas)?row.lojas.map((x:unknown)=>String(x)):[]
    let lojas=lojasCodigos.map((codigo:string)=>({codigo,nome:''}))
    if(lojasCodigos.length){
      const {data:lojasData}=await db.from('franquias_mop')
        .select('codigo,nome').in('codigo',lojasCodigos)
      const nomes=new Map((lojasData||[]).map((x:any)=>[String(x.codigo),String(x.nome||'')]))
      lojas=lojasCodigos.map((codigo:string)=>({codigo,nome:nomes.get(codigo)||''}))
    }

    await db.from('dna_cadastro_eventos').insert({
      solicitacao_id:id,
      tipo:'dados_visualizados',
      detalhe_publico:leituraRh && donoId!==user.id
        ? 'Dados do colaborador visualizados por perfil de consulta autorizado.'
        : 'Dados do colaborador visualizados pelo solicitante autenticado.'
    })

    return reply(200,{
      pedido:{
        id,
        status:String(row.status||''),
        etapa:String(row.etapa||''),
        motivo_publico:row.motivo_publico?String(row.motivo_publico):null,
        criado_em:row.criado_em,
        atualizado_em:row.atualizado_em
      },
      colaborador:{
        nome:String(dados.nome||''),
        cpf:String(dados.cpf||''),
        nascimento:String(dados.nascimento||''),
        email:String(dados.email||''),
        telefone:String(dados.telefone||''),
        perfil:String(row.perfil||''),
        subperfil:String(row.subperfil||''),
        lojas
      }
    },origin)
  }catch{
    return reply(503,{erro:'DETALHE_INDISPONIVEL'},origin)
  }
})