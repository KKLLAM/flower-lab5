const express=require('express'), jwt=require('jsonwebtoken'), swagger=require('swagger-ui-express'),yaml=require('js-yaml'),fs=require('node:fs'),path=require('node:path');
const db=require('./db'), svc=require('./service'), {err,val}=svc;
const {routes,U,querySchemas}=require('./contract');
const validId=v=>typeof v==='string'&&v.length===36&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
function validate(s,x,k){
 const fail=()=>{throw val('Некорректное поле: '+k);};
 if(s.type==='object'){if(!x||Array.isArray(x)||typeof x!=='object')fail();for(const key of s.required)if(!Object.hasOwn(x,key))throw val(`Отсутствует ${k}.${key}`);
 const o={};for(const [key,value] of Object.entries(x)){if(!Object.hasOwn(s.properties,key))fail();o[key]=validate(s.properties[key],value,`${k}.${key}`);}return o;}
 if(s.type==='array'){if(!Array.isArray(x)||x.length<s.minItems||x.length>s.maxItems)fail();return x.map((v,i)=>validate(s.items,v,`${k}[${i}]`));}
 if(s.type==='string'){if(typeof x!=='string')fail();if(s.format!=='password')x=x.trim();if(x.length<(s.minLength||1)||x.length>(s.maxLength||1000)||s.enum&&!s.enum.includes(x)||s.pattern&&!new RegExp(s.pattern).test(x))fail();
 if(s.format==='uuid'&&!validId(x))fail();if(s.format==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))fail();if(s.format==='password'&&Buffer.byteLength(x)>72)fail();
 if(s.format==='date-time'&&(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,19)!==x.slice(0,19)))fail();return x;}
 if(typeof x!=='number'||!Number.isFinite(x)||x<s.minimum||x>s.maximum||s.type==='integer'&&!Number.isInteger(x)||s.multipleOf&&Math.abs(x-Math.round(x*100)/100)>1e-9)fail();return x;
}
function listQuery(raw){const out={page:1,limit:20,in_stock_only:false};for(const [k,x] of Object.entries(raw)){
 if(!Object.hasOwn(querySchemas,k)||typeof x!=='string')throw err(400,'INVALID_QUERY_PARAM',`Некорректный параметр ${k}`);
 if(k==='in_stock_only'){if(!['true','false'].includes(x))throw err(400,'INVALID_QUERY_PARAM',`Некорректный параметр ${k}`);out[k]=x==='true';continue;}
 if(!((k==='max_price'?/^\d+(\.\d{1,2})?$/:/^\d+$/).test(x)))throw err(400,'INVALID_QUERY_PARAM',`Некорректный параметр ${k}`);
 if(k==='limit'&&Number(x)>100)throw err(422,'PAGINATION_LIMIT_EXCEEDED','Лимит страницы — 100');try{out[k]=validate(querySchemas[k],Number(x),k);}catch{throw err(400,'INVALID_QUERY_PARAM',`Некорректный параметр ${k}`);}}
 return out;}
function authorize(roles){return (req,res,next)=>{
 const m=/^Bearer ([^\s]+)$/i.exec(req.get('Authorization')||'');if(!m)return next(err(401,'UNAUTHORIZED','Нужен Bearer-токен'));
 try{const u=jwt.verify(m[1],process.env.JWT_SECRET,{algorithms:['HS256'],issuer:'flower-lab4',audience:'flower-api'});if(!validId(u.sub))throw Error();
 if(!roles.includes(u.role))return next(err(403,'INSUFFICIENT_ROLE','Операция недоступна этой роли'));req.shopUser={id:u.sub,role:u.role};next();}
 catch(x){next(err(401,x.name==='TokenExpiredError'?'TOKEN_EXPIRED':'UNAUTHORIZED','Токен истёк или недействителен'));}
};}
function limit(max,ms){const clients=new Map();return (req,res,next)=>{const key=req.ip,now=Date.now();let x=clients.get(key);
 if(!x||x.until<=now){for(const [k,v] of clients)if(v.until<=now)clients.delete(k);x={count:0,until:now+ms};clients.set(key,x);}
 if(++x.count>max){res.set('Retry-After',String(Math.ceil((x.until-now)/1000)));return next(err(429,'TOO_MANY_REQUESTS','Слишком много запросов'));}next();};}
function attach(app,{q=db.query,max=Number(process.env.RATE_MAX||30),windowMs=Number(process.env.RATE_WINDOW_MS||15000)}={}){
 if(!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(windowMs)||windowMs<1000)throw Error('Проверьте RATE_MAX и RATE_WINDOW_MS');
 const spec=path.join(__dirname,'../openapi.yaml');app.get('/openapi.yaml',(req,res)=>res.sendFile(spec));app.use('/docs',swagger.serve,swagger.setup(yaml.load(fs.readFileSync(spec,'utf8'))));
 const router=express.Router();
 const throttle=limit(max,windowMs);
 for(const [method,url,title,roles,name,status,body] of routes){const steps=[throttle];if(roles)steps.push(authorize(roles));if(body)steps.push((req,res,next)=>req.is('application/json')?next():next(err(415,'UNSUPPORTED_MEDIA_TYPE','Нужен application/json')),express.json({limit:'32kb'}));
 router[method](url.replace('{id}',':id'),...steps,async(req,res,next)=>{try{
 const p={...req.params};if(p.id&&!validId(p.id))throw err(400,'INVALID_UUID','Некорректный UUID');
 const b=body?validate(body,req.body,'body'):{};
 if(name==='createOrder'&&((b.delivery_type==='COURIER'&&!b.address)||(b.delivery_type==='PICKUP'&&b.address)))throw val('Адрес обязателен только при COURIER');
 const query=name==='products'?listQuery(req.query):{};
 const data=await svc[name]({q,p,b,query,user:req.shopUser});res.status(status).json({success:true,data});
 }catch(x){next(x);}});}
 router.use((x,req,res,next)=>{
 if(res.headersSent)return next(x);
 if(x.type==='entity.parse.failed')x=val('Некорректный JSON');
 if(x.type==='entity.too.large')x=err(413,'PAYLOAD_TOO_LARGE','Тело больше 32 КБ');
 if(x.status===415&&x.code!=='UNSUPPORTED_MEDIA_TYPE')x=err(415,'UNSUPPORTED_MEDIA_TYPE','Неподдерживаемая кодировка');
 if(!x.status){console.error('Shop:',x.code||x.name,x.number||'');x=[1205,1222].includes(x.number)||['ESOCKET','ETIMEOUT','ELOGIN','ENOTOPEN','ECONNCLOSED','EINSTLOOKUP','ECONNREFUSED','ENOTFOUND','ECONNRESET','ETIMEDOUT','40001','40P01','57P01','53300'].includes(x.code)?err(503,'DATABASE_UNAVAILABLE','База недоступна или занята; повторите позже'):err(500,'INTERNAL_ERROR','Внутренняя ошибка сервера');}
 res.status(x.status).json({success:false,error:{code:x.code,message:x.message}});
 });app.use('/api/v1',router);
}
module.exports={attach,authorize,limit,validate};
