require('dotenv').config();
const express=require('express');
const {attach}=require('./shop/app');
const app=express(); app.disable('x-powered-by');
if(process.env.RENDER==='true')app.set('trust proxy',1);
app.get('/healthz',async(req,res)=>{try{await require('./shop/db').query('SELECT 1');res.json({status:'ok'});}catch(e){res.status(503).json({status:'database_unavailable'});}});
attach(app); app.use(require('./dates'));
if(require.main===module){if((process.env.JWT_SECRET||'').length<32)throw Error('Задайте JWT_SECRET в .env (не менее 32 символов)');const port=Number(process.env.PORT||3000);const host=process.env.HOST||'127.0.0.1';app.listen(port,host,()=>console.log(`Listening on ${host}:${port}; Swagger: /docs/`));}
module.exports=app;
