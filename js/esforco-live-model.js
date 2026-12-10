/* PULSE official observation model. No network, fixtures or business data. */
(function(root){
'use strict';
const names=['Acionamentos','Protocolos acionados','Clientes novos','CPC','Agendamentos','Propostas digitadas'];
const absent=()=>Array(6).fill(null);
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const norm=s=>String(s).normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-BR');
const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
const dateLabel=s=>s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
const time=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=s=>time.format(new Date(s)).replace(',',' ·');
function parse(s){
 if(!s||!(/^[0-9a-f]{32}$/).test(s.run_id)||!day(s.start_date)||!day(s.end_date)||s.start_date>s.end_date||!Number.isFinite(Date.parse(s.published_at))||!Array.isArray(s.rows)||s.row_count!==s.rows.length)throw Error('Snapshot incompatível');
 const stores=new Map(),people=new Map();let total=null,consultants=0;
 for(const r of s.rows){
  if(!Array.isArray(r)||r.length!==13||![0,1,2,3,10,11,12].every(i=>typeof r[i]==='string')||!r.slice(4,10).every(valid)||r[10]!==dateLabel(s.start_date)||r[11]!==dateLabel(s.end_date))throw Error('Registro inválido');
  const v=r.slice(4,10),code=r[1],name=r[2]; 
  if(r[0]==='TOTAL_GERAL'&&!total&&code===''&&r[3]==='')total=v;
  else if(r[0]==='LOJA'&&code&&r[3]===''&&!stores.has(code))stores.set(code,{code,name,v});
  else if(r[0]==='CONSULTOR'&&code&&norm(r[3])){let list=people.get(code);if(!list)people.set(code,list=new Map());const key=norm(r[3]);if(list.has(key))throw Error('Consultor duplicado');list.set(key,{name:r[3],v});consultants++;}
  else throw Error('Identidade inválida');
 }
 if(!total||stores.size!==s.store_count||consultants!==s.consultant_count||1+stores.size+consultants!==s.row_count||[...people.keys()].some(c=>!stores.has(c)))throw Error('Contagem inválida');
 return {id:s.run_id,published:s.published_at,start:s.start_date,end:s.end_date,total,stores,people};
}
function build(rows,active){
 if(!Array.isArray(rows)||!rows.length||rows.length>22)throw Error('Histórico inválido');
 const snaps=rows.map(parse).sort((a,b)=>Date.parse(a.published)-Date.parse(b.published)||a.id.localeCompare(b.id));
 if(snaps.at(-1).id!==active||new Set(snaps.map(x=>x.id)).size!==snaps.length||snaps.some(x=>x.start!==snaps.at(-1).start))throw Error('Ponteiro ou competência incompatível');
 return snaps;
}
function interval(snaps,k){const a=snaps[k-1],b=snaps[k];if(!a||!b)return {ok:false,minutes:null,reason:'Sem referência anterior'};const minutes=(Date.parse(b.published)-Date.parse(a.published))/60000;
 if(minutes<=0||a.start!==b.start||a.end!==b.end)return {ok:false,minutes,reason:'Períodos diferentes ou horários iguais'};
 return {ok:true,minutes,reason:minutes>60?'Lacuna superior a 60 min':''};
}
function values(snaps,k,mode,code=null,person=null){const take=s=>!s?null:code===null?s.total:person===null?s.stores.get(code)?.v:s.people.get(code)?.get(person)?.v;
 const b=take(snaps[k]);if(!b)return absent();if(mode==='month')return b.slice();
 if(!interval(snaps,k).ok)return absent();const a=take(snaps[k-1]);return a?b.map((n,i)=>n-a[i]):absent();
}
function aggregate(snaps,k,mode,codes,all){if(all)return values(snaps,k,mode);if(!codes.length)return absent();const arr=codes.map(c=>values(snaps,k,mode,c));return names.map((_,i)=>arr.every(a=>Number.isSafeInteger(a[i]))?arr.reduce((n,a)=>n+a[i],0):null);}
function signal(snaps,k,code){const d=values(snaps,k,'window',code),iv=interval(snaps,k);if(d.some(n=>n===null))return 'gap';if(d.some(n=>n<0))return 'review';if(iv.minutes>60)return 'gap';if(d[0]===0)return 'zero';if(d[0]>0&&d[5]===0)return 'none';return 'normal';}
function ratio(a,b){return Number.isFinite(a)&&a>=0&&Number.isFinite(b)&&b>0?a/b*100:null;}
const api={names,build,parse,interval,values,aggregate,signal,ratio,stamp,dateLabel,norm};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PulseModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
