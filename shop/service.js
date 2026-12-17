const db=require('./db');
const crypto=require('node:crypto');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const err=(status,code,message)=>Object.assign(new Error(message),{status,code});
const val=m=>err(400,'VALIDATION_ERROR',m);
const absent=(code,m)=>err(404,code,m);
const conflict=(code,m)=>err(409,code,m);
const one=async(q,s,p)=>(await q(s,p))[0];
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const otpHash=(id,code)=>crypto.createHmac('sha256',process.env.JWT_SECRET).update(id+':'+code).digest('hex');
const byn=c=>c/100;
const cents=x=>Math.round(x*100);
const discount=(c,p)=>Math.round(c*(100-p)/100);
function markdown(hours){return hours<24?30:hours<=48?15:0;}
function allocate(batches,need,now){
 const out=[];
 for(const b of batches){const hours=(+b.expires_at-now)/3600000;if(hours<=0||!b.qty_available||!need)continue;
 const stems=Math.min(need,b.qty_available);b.qty_available-=stems;need-=stems;
 const markdown_pct=markdown(hours);out.push({batch_id:b.id,stems,markdown_pct,discounted_unit_cents:discount(b.unit_cents,markdown_pct)});
 }
 if(need)throw conflict('INSUFFICIENT_STOCK','Недостаточно свежих цветов');return out;
}
const recipes=(q,id)=>q(`SELECT c.flower_id,f.name flower,c.stem_count FROM shop.product_compositions c JOIN shop.flowers f ON f.id=c.flower_id WHERE c.product_id=@id ORDER BY c.flower_id`,{id});
const batchRows=(q,flower,now,lock=false)=>q(`SELECT id,unit_cents,qty_available,expires_at FROM shop.flower_batches ${lock?'WITH (UPDLOCK,HOLDLOCK)':''} WHERE flower_id=@flower AND expires_at>@now AND qty_available>0 ORDER BY expires_at,id`,{flower,now:new Date(now)});
async function productView(q,p,now){
 const composition=await recipes(q,p.id);let available=composition.length?Infinity:0, price=p.assembly_cents;const markdowns=[];
 for(const c of composition){const batches=await batchRows(q,c.flower_id,now);available=Math.min(available,Math.floor(batches.reduce((n,b)=>n+b.qty_available,0)/c.stem_count));
 if(available>0){for(const a of allocate(batches,c.stem_count,now)){price+=a.stems*a.discounted_unit_cents;markdowns.push(a.markdown_pct);}}}
 return {id:p.id,name:p.name,description:p.description,assembly_fee:byn(p.assembly_cents),composition:composition.map(({flower,stem_count})=>({flower,stems:stem_count})),available_qty:available,final_price:available?byn(price):null,markdown_pct:available?Math.max(0,...markdowns):null};
}
async function issue(q,u){
 const refresh=crypto.randomBytes(32).toString('hex');
 const access=jwt.sign({role:u.role},process.env.JWT_SECRET,{subject:u.id,issuer:'flower-lab4',audience:'flower-api',algorithm:'HS256',expiresIn:900});
 await q('INSERT shop.refresh_tokens(token_hash,user_id,expires_at) VALUES(@hash,@id,DATEADD(day,7,SYSUTCDATETIME()))',{hash:sha(refresh),id:u.id});
 return {access_token:access,refresh_token:refresh,expires_in:900,role:u.role};
}
const findUser=(q,field,value)=>one(q,`SELECT id,email,password_hash,role,is_verified FROM shop.users WHERE ${field}=@v`,{v:value});
async function register({b}){
 const hash=await bcrypt.hash(b.password,12);let id,code;
 try{await db.tx(async q=>{
 id=(await one(q,`INSERT shop.users(email,password_hash,full_name,phone,role) OUTPUT inserted.id VALUES(@email,@hash,@full_name,@phone,'CLIENT')`,{email:b.email.toLowerCase(),hash,full_name:b.full_name,phone:b.phone})).id;
 code=String(crypto.randomInt(100000,1000000));
 await q('INSERT shop.email_verifications(user_id,code_hash,expires_at) VALUES(@id,@hash,DATEADD(minute,10,SYSUTCDATETIME()))',{id,hash:otpHash(id,code)});
 });}catch(e){if(([2601,2627].includes(e.number)||e.code==='23505'))throw conflict('EMAIL_ALREADY_EXISTS','Email уже занят');throw e;}
 if(!process.env.DATABASE_URL || process.env.OTP_LOG==='true')console.log(`LOCAL OTP: ${b.email} → ${code}`);
 return {user_id:id,is_verified:false,expires_in:600};
}
async function verify({b}){
 const out=await db.tx(async q=>{
 const u=await findUser(q,'id',b.user_id);if(!u)throw absent('USER_NOT_FOUND','Аккаунт не найден');
 const a=await one(q,'SELECT code_hash,expires_at,attempts,is_used FROM shop.email_verifications WITH (UPDLOCK,HOLDLOCK) WHERE user_id=@id',{id:u.id});
 if(!a||a.is_used||a.attempts>=5||a.expires_at<=new Date())throw err(410,'OTP_EXPIRED','Код истёк, использован или исчерпаны попытки');
 if(!crypto.timingSafeEqual(Buffer.from(a.code_hash,'hex'),Buffer.from(otpHash(u.id,b.code),'hex'))){await q('UPDATE shop.email_verifications SET attempts=attempts+1 WHERE user_id=@id',{id:u.id});return null;}
 await q('UPDATE shop.email_verifications SET is_used=1 WHERE user_id=@id; UPDATE shop.users SET is_verified=1 WHERE id=@id',{id:u.id});return issue(q,u);
 });if(!out)throw err(400,'INVALID_OTP_CODE','Неверный код');return out;
}
async function login({q,b}){
 const u=await findUser(q,'email',b.email.toLowerCase());if(!u||!await bcrypt.compare(b.password,u.password_hash))throw err(401,'INVALID_CREDENTIALS','Неверный email или пароль');
 if(!u.is_verified)throw err(403,'EMAIL_NOT_VERIFIED','Подтвердите почту');return issue(q,u);
}
async function refresh({b}){return db.tx(async q=>{
 const row=await one(q,`DELETE shop.refresh_tokens OUTPUT deleted.user_id WHERE token_hash=@hash AND expires_at>SYSUTCDATETIME()`,{hash:sha(b.refresh_token)});
 if(!row)throw err(401,'INVALID_REFRESH_TOKEN','Токен недействителен');const user=await findUser(q,'id',row.user_id);return issue(q,user);
});}
async function products({q,query}){
 const rows=await q('SELECT id,name,description,assembly_cents FROM shop.products WHERE is_active=1 ORDER BY name,id');
 const now=Date.now(), out=[];for(const row of rows){const x=await productView(q,row,now);if(query.in_stock_only&&!x.available_qty)continue;if(query.max_price!==undefined&&(x.final_price===null||x.final_price>query.max_price))continue;out.push(x);}
 const start=(query.page-1)*query.limit;return out.slice(start,start+query.limit);
}
async function product({q,p}){const row=await one(q,'SELECT id,name,description,assembly_cents FROM shop.products WHERE id=@id AND is_active=1',p);if(!row)throw absent('PRODUCT_NOT_FOUND','Букет не найден');return productView(q,row,Date.now());}
async function getPromo(q,code,now,lock=false){return one(q,`SELECT id,code,discount_pct,valid_until,max_uses,used_count FROM shop.promo_codes ${lock?'WITH (UPDLOCK,HOLDLOCK)':''} WHERE code=@code`,{code});}
const usable=(a,now)=>a&&+a.valid_until>now&&a.used_count<a.max_uses;
async function promo({q,b}){const now=Date.now(),a=await getPromo(q,b.code.toUpperCase());if(!a)throw absent('PROMO_NOT_FOUND','Нет такого промокода');if(!usable(a,now))throw err(422,'PROMO_EXPIRED_OR_LIMIT','Промокод истёк или исчерпан');const c=cents(b.subtotal),f=discount(c,a.discount_pct);return {code:a.code,discount_pct:a.discount_pct,discount_amount:byn(c-f),final_amount:byn(f)};}
async function createOrder({b,user}){return db.tx(async q=>{
 const now=Date.now(), staged=[], demands=new Set(), stock=new Map();
 const promotion=b.promo_code?await getPromo(q,b.promo_code.toUpperCase(),now,true):null;
 if(b.promo_code&&!usable(promotion,now))throw err(422,'PROMO_CODE_INVALID','Промокод недоступен');
 for(const item of b.items){const product=await one(q,'SELECT id,assembly_cents FROM shop.products WHERE id=@id AND is_active=1',{id:item.product_id});if(!product)throw absent('PRODUCT_NOT_FOUND','Букет не найден');
 const composition=await recipes(q,product.id);if(!composition.length)throw conflict('INSUFFICIENT_STOCK','Для букета не задан состав');
 for(const r of composition)demands.add(r.flower_id);staged.push({item,product,composition,allocations:[],line:product.assembly_cents*item.qty});}
 for(const f of [...demands].sort())stock.set(f,await batchRows(q,f,now,true));
 let subtotal=0;
 for(const line of staged){for(const r of line.composition){const allocated=allocate(stock.get(r.flower_id),r.stem_count*line.item.qty,now);line.allocations.push(...allocated);for(const a of allocated)line.line+=a.stems*a.discounted_unit_cents;}subtotal+=line.line;}
 if(!Number.isSafeInteger(subtotal))throw val('Сумма слишком велика');
 const total=discount(subtotal,promotion?.discount_pct||0);
 const o=await one(q,`INSERT shop.orders(user_id,promo_id,delivery_type,address,total_cents) OUTPUT inserted.id VALUES(@userId,@promoId,@delivery,@address,@total)`,{userId:user.id,promoId:promotion?.id||null,delivery:b.delivery_type,address:b.delivery_type==='COURIER'?b.address:null,total});
 for(const x of staged){const item=await one(q,`INSERT shop.order_items(order_id,product_id,qty,line_cents,greeting_card) OUTPUT inserted.id VALUES(@o,@p,@qty,@line,@card)`,{o:o.id,p:x.product.id,qty:x.item.qty,line:x.line,card:x.item.greeting_card||null});
 for(const a of x.allocations){await q('UPDATE shop.flower_batches SET qty_available=qty_available-@stems,qty_reserved=qty_reserved+@stems WHERE id=@batch_id',{batch_id:a.batch_id,stems:a.stems});await q(`INSERT shop.order_allocations(item_id,batch_id,stems,discounted_unit_cents) VALUES(@id,@batch_id,@stems,@discounted_unit_cents)`,{id:item.id,batch_id:a.batch_id,stems:a.stems,discounted_unit_cents:a.discounted_unit_cents});}}
 if(promotion)await q('UPDATE shop.promo_codes SET used_count=used_count+1 WHERE id=@id',{id:promotion.id});
 return {order_id:o.id,status:'NEW',total_amount:byn(total),payment_url:`/api/v1/orders/${o.id}/pay`};
});}
async function myOrders({q,user}){const rows=await q('SELECT id order_id,status,total_cents,created_at FROM shop.orders WHERE user_id=@id ORDER BY created_at DESC,id',{id:user.id});return rows.map(({total_cents,...r})=>({...r,total_amount:byn(Number(total_cents))}));}
const transitions={PAID:'IN_ASSEMBLY',IN_ASSEMBLY:'READY',READY:'DELIVERED'};
async function status({b,p}){return db.tx(async q=>{
 const a=await one(q,'SELECT status FROM shop.orders WITH (UPDLOCK,HOLDLOCK) WHERE id=@id',p);if(!a)throw absent('ORDER_NOT_FOUND','Заказ не найден');
 if(transitions[a.status]!==b.status)throw conflict('INVALID_STATUS_TRANSITION','Недопустимый переход статуса');
 await q('UPDATE shop.orders SET status=@status,florist_comment=COALESCE(@comment,florist_comment) WHERE id=@id',{...p,status:b.status,comment:b.florist_comment||null});return {order_id:p.id,previous_status:a.status,current_status:b.status};
});}
async function pay({p,user}){return db.tx(async q=>{
 const a=await one(q,'SELECT status,user_id FROM shop.orders WITH (UPDLOCK,HOLDLOCK) WHERE id=@id',p);if(!a)throw absent('ORDER_NOT_FOUND','Заказ не найден');
 if(a.user_id!==user.id)throw err(403,'ACCESS_DENIED','Это чужой заказ');
 if(a.status!=='NEW')throw conflict('INVALID_STATUS_TRANSITION','Оплата возможна только для NEW');
 await q(`UPDATE b SET b.qty_reserved=b.qty_reserved-x.stems FROM shop.flower_batches b JOIN (SELECT a.batch_id,SUM(a.stems) stems FROM shop.order_allocations a JOIN shop.order_items i ON i.id=a.item_id WHERE i.order_id=@id GROUP BY a.batch_id) x ON x.batch_id=b.id; UPDATE shop.orders SET status='PAID' WHERE id=@id`,p);
 return {order_id:p.id,previous_status:'NEW',current_status:'PAID'};
});}
async function newBatch({b}){return db.tx(async q=>{
 const date=new Date(b.expires_at);if(!Number.isFinite(+date)||+date<=Date.now())throw val('Срок свежести должен быть в будущем');
 let f=await one(q,'SELECT id FROM shop.flowers WITH (UPDLOCK,HOLDLOCK) WHERE name=@name',{name:b.flower_name});
 if(!f)f=await one(q,'INSERT shop.flowers(name) OUTPUT inserted.id VALUES(@name)',{name:b.flower_name});
 const row=await one(q,`INSERT shop.flower_batches(flower_id,unit_cents,qty_available,expires_at) OUTPUT inserted.id VALUES(@id,@price,@qty,@date)`,{id:f.id,price:cents(b.unit_price),qty:b.qty,date});return {batch_id:row.id,flower_name:b.flower_name,qty_available:b.qty};
});}
module.exports={err,val,allocate,markdown,discount,register,verify,login,refresh,products,product,createOrder,myOrders,status,pay,newBatch,promo};
