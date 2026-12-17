require('dotenv').config();
const fs=require('node:fs');
const path=require('node:path');
const bcrypt=require('bcryptjs');
async function init(){
 if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL first');
 const {pool}=require('./postgres');
 try{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(562604)');
  await client.query(fs.readFileSync(path.join(__dirname,'../db/postgres.sql'),'utf8'));
  await client.query('CREATE TABLE IF NOT EXISTS shop.seed_versions (name text PRIMARY KEY)');
  const seed=await client.query("INSERT INTO shop.seed_versions VALUES ('flower5-v1') ON CONFLICT DO NOTHING RETURNING name");
  if(seed.rowCount){
   const accounts=[['ADMIN','Демо-администратор','+375291234561'],['FLORIST','Демо-флорист','+375291234562'],['CLIENT','Демо-покупатель','+375291234563']];
   const passwords=accounts.map(([role])=>process.env['DEMO_'+role+'_PASSWORD']||'');
   if(new Set(passwords).size!==3 || passwords.some(p=>p.length<16||Buffer.byteLength(p)>64))throw Error('Set three distinct DEMO_*_PASSWORD values (16–64 ASCII characters recommended)');
   for(const [i,[role,name,phone]] of accounts.entries())await client.query('INSERT INTO shop.users(email,password_hash,full_name,phone,role,is_verified) VALUES($1,$2,$3,$4,$5,1)',[role.toLowerCase()+'@flowers.example',await bcrypt.hash(passwords[i],12),name,phone,role]);
   const rose='11111111-1111-4111-8111-111111111101', bouquet='22222222-2222-4222-8222-222222222201';
   await client.query('INSERT INTO shop.flowers(id,name) VALUES ($1,$2)',[rose,'Роза Охара']);
   await client.query('INSERT INTO shop.products(id,name,description,assembly_cents) VALUES($1,$2,$3,1500)',[bouquet,'Нежность утра','Букет из 15 роз']);
   await client.query('INSERT INTO shop.product_compositions VALUES($1,$2,15)',[bouquet,rose]);
   await client.query("INSERT INTO shop.flower_batches(flower_id,unit_cents,qty_available,expires_at) VALUES($1,750,15,now()+interval '36 hours'),($1,750,45,now()+interval '96 hours')",[rose]);
   await client.query("INSERT INTO shop.promo_codes(code,discount_pct,valid_until,max_uses) VALUES('SPRING10',10,now()+interval '365 days',100)");
  }
  await client.query('COMMIT');console.log(seed.rowCount?'PostgreSQL: demo data created':'PostgreSQL: already initialized');
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
 }finally{await pool.end();}
}
init().catch(e=>{console.error('Database initialization failed:',e.code||e.message);process.exitCode=1;});
