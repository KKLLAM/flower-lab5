const assert=require('node:assert/strict');
async function main(){
 const origin=new URL(process.argv[2]);
 assert(origin.protocol==='https:'||['127.0.0.1','localhost'].includes(origin.hostname),'Use HTTPS');
 assert(!origin.username&&!origin.password,'Do not pass credentials in URL');
 async function get(path,status=200,options){const r=await fetch(new URL(path,origin),{signal:AbortSignal.timeout(90000),...options});assert.equal(r.status,status,`${path}: expected ${status}, got ${r.status}`);console.log(`${r.status} ${path}`);return r;}
 await get('/docs/');await get('/openapi.yaml');
 assert.equal((await (await get('/healthz')).json()).status,'ok');
 const products=await (await get('/api/v1/products')).json();assert(products.success&&products.data.some(p=>p.name==='Нежность утра'),'No demo bouquet');
 const dates=await (await get('/api/v1/dates/difference',200,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dateFrom:'01.05.2026',dateTo:'04.05.2026'})})).json();
 assert.equal(dates.data.days,3);
 if(process.env.CHECK_DEMO_ROLES==='true'){
  for(const role of ['ADMIN','FLORIST','CLIENT']){
   const password=process.env[`DEMO_${role}_PASSWORD`];assert(password,`Missing DEMO_${role}_PASSWORD`);
   const {data,success}=await (await get('/api/v1/auth/login',200,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:role.toLowerCase()+'@flowers.example',password})})).json();
   assert(success&&data.role===role);console.log(`Verified role: ${role}`);
   if(role==='CLIENT')await get('/api/v1/inventory/batches',403,{method:'POST',headers:{Authorization:'Bearer '+data.access_token}});
  }
 }
 console.log('Проверка развёрнутого сервера пройдена.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
