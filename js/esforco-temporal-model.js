/* Exact-period selection: no summing different dates, no inferred zeroes. */
(function(root){
'use strict';
const zone='America/Sao_Paulo';
function today(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
function valid(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;}
function shift(s,n){if(!valid(s))throw Error('Data inválida');const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function range(choice,start,end,now=new Date()){
 const t=today(now);
 if(choice==='month')return null;
 if(choice==='today')start=end=t;
 else if(choice==='yesterday')start=end=shift(t,-1);
 else if(choice==='week'){end=t;start=shift(t,-((new Date(t+'T00:00:00Z').getUTCDay()+6)%7));}
 else if(choice!=='custom')throw Error('Período inválido.');
 if(!valid(start)||!valid(end)||start>end||end>t||(Date.parse(end)-Date.parse(start))/86400000>30)throw Error('Informe datas válidas, até hoje, em um intervalo de até 31 dias.');
 return {kind:start===end?'DAY':'INTERVAL',start,end};
}
function adapt(row,requested,M,scopeCodes=null){
 const expected=scopeCodes?scopeCodes.length:35;
 const p=row?.payload;
 if(!p||row.kind!==requested.kind||row.start_date!==requested.start||row.end_date!==requested.end||p.run_id!==row.run_id||p.kind!==row.kind||p.start_date!==row.start_date||p.end_date!==row.end_date||p.scope_size!==expected||p.schema_version!==1||p.source!=='SCREEN_CRAB_DAILY'||!Array.isArray(p.missing_store_codes)||!Array.isArray(p.observed_store_codes)||p.stores+p.missing_store_codes.length!==expected||p.observed_store_codes.length!==p.stores||p.coverage_status!==(p.missing_store_codes.length?'PARTIAL_SCOPE':'FULL_SCOPE'))throw Error('Publicação temporal incompatível.');
 const s=M.parse({run_id:row.run_id,start_date:row.start_date,end_date:row.end_date,published_at:row.observed_until,rows:p.rows,row_count:p.row_count,store_count:p.stores,consultant_count:p.consultants});
 const actual=[...s.stores.keys()].sort(),obs=[...p.observed_store_codes].sort(),missing=p.missing_store_codes;
 if(JSON.stringify(actual)!==JSON.stringify(obs)||new Set([...obs,...missing]).size!==expected||(scopeCodes&&[...obs,...missing].some(c=>!scopeCodes.includes(c)))||JSON.stringify(s.total)!==JSON.stringify(p.total)||!p.discrepancies||typeof p.discrepancies!=='object'||Array.isArray(p.discrepancies))throw Error('Cobertura ou totais incompatíveis.');
 return {snap:s,meta:{missing:[...missing],scope:expected,discrepancies:p.discrepancies}};
}
const api={today,shift,range,adapt};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PulseTemporal=api;
})(typeof globalThis!=='undefined'?globalThis:this);
