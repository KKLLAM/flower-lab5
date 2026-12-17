const test=require('node:test'), assert=require('node:assert/strict');
const express=require('express'),jwt=require('jsonwebtoken');
const {markdown,allocate,discount}=require('../shop/service');
const {attach}=require('../shop/app');
const {routes}=require('../shop/contract');
const now=Date.now();
test('FEFO, уценка и недостаток остатков',()=>{
 assert.deepEqual([0.1,23.99,24,48,48.01].map(markdown),[30,30,15,15,0]);
 const stock=[{id:'early',unit_cents:750,qty_available:15,expires_at:new Date(now+36*3600000)},{id:'late',unit_cents:750,qty_available:45,expires_at:new Date(now+96*3600000)}];
 assert.deepEqual(allocate(stock,16,now).map(a=>[a.batch_id,a.stems,a.discounted_unit_cents]),[['early',15,638],['late',1,750]]);
 assert.throws(()=>allocate(stock,45,now),{code:'INSUFFICIENT_STOCK'});
 assert.equal(discount(11070,10),9963);
});
test('Swagger, маршрут ЛР3, 401, 403, 429 и валидация',async()=>{
 process.env.JWT_SECRET='test-secret-only-not-for-deployment';
 const app=express();attach(app,{max:5,windowMs:15000,q:async()=>[]}); app.use(require('../dates'));
 const srv=app.listen(0,'127.0.0.1'); await new Promise(r=>srv.once('listening',r));
 const url='http://127.0.0.1:'+srv.address().port;
 try{
 assert.equal(routes.length,12);assert.equal((await fetch(url+'/docs/')).status,200);
 const r=await fetch(url+'/api/v1/dates/difference',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dateFrom:'01.01.0001',dateTo:'02.01.0001'})});assert.equal((await r.json()).data.days,1);
 assert.equal((await fetch(url+'/api/v1/orders/my')).status,401);
 const token=jwt.sign({role:'CLIENT'},process.env.JWT_SECRET,{subject:'33333333-3333-4333-8333-333333333301',issuer:'flower-lab4',audience:'flower-api',expiresIn:900});
 const denied=await fetch(url+'/api/v1/inventory/batches',{method:'POST',headers:{Authorization:'Bearer '+token}});assert.equal(denied.status,403);assert.equal((await denied.json()).error.code,'INSUFFICIENT_ROLE');
 assert.equal((await fetch(url+'/api/v1/products?limit=101')).status,422);
 assert.deepEqual(await (await fetch(url+'/api/v1/products')).json(),{success:true,data:[]});
 const bad=await fetch(url+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(bad.status,400);
 const limited=await fetch(url+'/api/v1/products');assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('Retry-After'))>0);
 }finally{await new Promise(r=>srv.close(r));}
});
