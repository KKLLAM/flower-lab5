const sql=require('mssql');
let connecting;
function pool(){
  if(!connecting){
    const p=new sql.ConnectionPool({server:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||1433),database:process.env.DB_NAME||'FlowerLab4',user:process.env.DB_USER||'flower_lab4_app',password:process.env.DB_PASSWORD,options:{encrypt:process.env.DB_ENCRYPT!=='false',trustServerCertificate:process.env.DB_TRUST_SERVER_CERTIFICATE==='true',useUTC:true},connectionTimeout:5000,requestTimeout:8000});
    p.on('error',e=>console.error('SQL pool:',e.code));
    connecting=p.connect().catch(async e=>{connecting=undefined;await p.close().catch(()=>{});throw e;});
  } return connecting;
}
async function query(text,args={},conn){
 const rq=(conn||await pool()).request();
 for(const [k,v] of Object.entries(args))rq.input(k,v===null?sql.NVarChar:nullType(v),v);
 const r=await rq.query(text); return r.recordset||[];
}
function nullType(v){ if(typeof v==='number'&&!Number.isInteger(v))return sql.Decimal(10,2); if(v instanceof Date)return sql.DateTime2(3); if(typeof v==='number')return v>2147483647?sql.BigInt:sql.Int; if(typeof v==='boolean')return sql.Bit; return sql.NVarChar; }
async function tx(fn){const t=(await pool()).transaction();await t.begin(sql.ISOLATION_LEVEL.SERIALIZABLE); try{const x=await fn((a,b)=>query(a,b,t));await t.commit();return x;}catch(e){await t.rollback().catch(()=>{});throw e;}}
module.exports=process.env.DATABASE_URL?require('./postgres'):{query,tx};
