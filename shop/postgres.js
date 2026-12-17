const {Pool}=require('pg');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:5000,statement_timeout:8000});
pool.on('error',e=>console.error('Postgres pool:',e.code||e.name));
// Translate only SQL written by the application. User values are always bound parameters.
function compile(text,args){
  const locked=text.includes('WITH (UPDLOCK,HOLDLOCK)');
  let sql=text.trim().replace(/\s*WITH \(UPDLOCK,HOLDLOCK\)/g,'')
    .replace(/DATEADD\((day|minute),(\d+),SYSUTCDATETIME\(\)\)/g,"(CURRENT_TIMESTAMP + INTERVAL '$2 $1')")
    .replace(/SYSUTCDATETIME\(\)/g,'CURRENT_TIMESTAMP')
    .replace(/^INSERT shop\./,'INSERT INTO shop.')
    .replace(/ OUTPUT inserted\.id (VALUES\(.*\))$/s,' $1 RETURNING id')
    .replace(/^DELETE (shop\.\w+) OUTPUT deleted\.user_id (WHERE .*)$/s,'DELETE FROM $1 $2 RETURNING user_id');
  if(sql.startsWith('UPDATE b SET b.qty_reserved=')) sql=`UPDATE shop.flower_batches b SET qty_reserved=b.qty_reserved-x.stems FROM (SELECT a.batch_id,SUM(a.stems)::integer stems FROM shop.order_allocations a JOIN shop.order_items i ON i.id=a.item_id WHERE i.order_id=@id GROUP BY a.batch_id) x WHERE x.batch_id=b.id`;
  if(locked)sql+=' FOR UPDATE';
  const keys=[];
  sql=sql.replace(/@(\w+)/g,(_,k)=>{if(!Object.hasOwn(args,k))throw Error('Unknown SQL parameter: '+k);if(!keys.includes(k))keys.push(k);return '$'+(keys.indexOf(k)+1);});
  return [sql,keys.map(k=>args[k])];
}
async function query(text,args={},client=pool){
  let rows=[];
  for(const statement of text.split(';').filter(s=>s.trim())){
    const [sql,values]=compile(statement,args);
    rows=(await client.query(sql,values)).rows;
  }
  return rows;
}
async function tx(fn){
  const c=await pool.connect();
  try{await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');const result=await fn((s,args)=>query(s,args,c));await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
  finally{c.release();}
}
module.exports={pool,query,tx};
