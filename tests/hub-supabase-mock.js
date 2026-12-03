(() => {
 const states=['na_fila','emitindo','enviado','erro'];
 let orders=Array.from({length:36},(_,i)=>({id:i+1,numero_usuario:i+1,user_id:'mock-user',franquia_codigo:'12345',franquia_nome:'Loja teste',whatsapp:'5527999999999',status:states[i%4],criado_em:new Date(Date.UTC(2026,10,i%28+1,15)).toISOString()}));
 const user=()=>{const email=sessionStorage.getItem('qa-user');return email?{id:'mock-user',email,email_confirmed_at:'2026-11-01'}:null};
 window.QA_CALLS=[];
 function query(table){
  let rows=table==='pedidos_mop'?orders.slice():table==='franquias_mop'?[{codigo:'12345',nome:'Loja teste',ativo:true}]:[];
  let inserted=null,one=false,start=0,end=Infinity;
  const q={select(){return q},eq(k,v){rows=rows.filter(x=>String(x[k])===String(v));return q},in(k,v){rows=rows.filter(x=>v.includes(x[k]));return q},order(k,opt={}){rows.sort((a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*(opt.ascending===false?-1:1));return q},limit(n){end=n-1;return q},range(a,b){start=a;end=b;return q},abortSignal(){return q},maybeSingle(){one=true;return q},single(){one=true;return q},insert(x){window.QA_CALLS.push({table,method:'insert',payload:x});inserted={...x,id:99,numero_usuario:99,status:'na_fila',criado_em:'2026-11-30T15:00:00Z'};orders.push(inserted);return q},then(resolve,reject){return Promise.resolve({data:inserted||(one?(rows[0]||null):rows.slice(start,end+1)),error:null,count:rows.length}).then(resolve,reject)}};
  return q;
 }
 window.supabase={createClient(){return {from:query,auth:{getUser:async()=>({data:{user:user()},error:null}),getSession:async()=>({data:{session:user()?{user:user()}:null},error:null}),signInWithPassword:async({email,password})=>{if(password!=='synthetic-test-password')return {error:{message:'invalid'}};sessionStorage.setItem('qa-user',email);return {data:{user:user()},error:null}},signOut:async()=>{sessionStorage.removeItem('qa-user');return {error:null}},onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signInWithOtp:async()=>({error:null}),updateUser:async()=>({error:null})},rpc:async(name,args)=>{window.QA_CALLS.push({name,args});return {data:{criados:1,ignorados:0},error:null}},functions:{invoke:async()=>({data:null,error:null})},storage:{from:()=>({download:async()=>({data:new Blob(['test']),error:null})})}}}};
})();