// Local only. Default: catalogue/roles checks (login creates a refresh token). --order changes demo data.
require('dotenv').config();const assert=require('node:assert/strict');
const mutation=process.argv.includes('--order');const base=`http://127.0.0.1:${process.env.PORT||3000}/api/v1`;
async function call(method,path,{body,token,status=200}={}){const r=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});const j=await r.json();assert.equal(r.status,status,j.error?.code+': '+j.error?.message);console.log(method,path,r.status);return j.data;}
const login=async(role,password)=>(await call('POST','/auth/login',{body:{email:`${role}@flowers.example`,password:process.env[`DEMO_${role.toUpperCase()}_PASSWORD`]||password}})).access_token;
(async()=>{
 const cat=await call('GET','/products');const bouquet=cat.find(x=>x.name==='Нежность утра');assert.ok(bouquet);const token=await login('client','FlowerClient2026!');
 await call('GET','/orders/my',{token});await call('POST','/inventory/batches',{token,status:403});
 const promo=await call('POST','/promo-codes/validate',{token,body:{code:'SPRING10',subtotal:100}});assert.equal(promo.final_amount,90);
 if(mutation){assert.ok(bouquet.available_qty>0,'Нет доступных букетов');const order=await call('POST','/orders',{token,status:201,body:{delivery_type:'PICKUP',promo_code:'SPRING10',items:[{product_id:bouquet.id,qty:1}]}});console.log('Заказ',order.order_id,'BYN:',order.total_amount);await call('POST',order.payment_url.replace('/api/v1',''),{token});const staff=await login('florist','FlowerFlorist2026!');await call('PATCH',`/orders/${order.order_id}/status`,{token:staff,body:{status:'IN_ASSEMBLY'}});}
 console.log(process.env.DATABASE_URL?'Проверка API с PostgreSQL пройдена.':'Проверка API с SQL Server пройдена.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
