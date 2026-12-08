const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),dep=n=>require(path.join(root,'backend/node_modules',n));
dep('dotenv').config({path:path.join(root,'backend/.env'),quiet:true});
const mongoose=dep('mongoose'),name='gradesense_qa_'+crypto.randomBytes(8).toString('hex');
(async()=>{const conn=await mongoose.createConnection(process.env.MONGO_URI,{dbName:name,autoIndex:false,serverSelectionTimeoutMS:10000}).asPromise();
 const c=conn.collection('assessments'),teacher=new mongoose.Types.ObjectId();
 try{
  await c.createIndex({teacher:1,pdfHash:1},{unique:true,sparse:true});await c.insertOne({teacher,title:'manual one'});
  let rejected=false;try{await c.insertOne({teacher,title:'manual two'});}catch(e){rejected=e.code===11000;}
  if(!rejected)throw new Error('Legacy defect was not reproduced');
  await require(path.join(root,'backend/utils/assessmentHashIndex')).ensureAssessmentHashIndex(conn);
  await c.insertOne({teacher,title:'manual two'});await c.insertOne({teacher,pdfHash:'fixed-content-hash'});
  let unique=false;try{await c.insertOne({teacher,pdfHash:'fixed-content-hash'});}catch(e){unique=e.code===11000;}
  if(!unique)throw new Error('Hash uniqueness lost');
  const indexes=await c.indexes();if(indexes.some(i=>i.name==='teacher_1_pdfHash_1'))throw new Error('Legacy index remains');
  fs.writeFileSync(path.join(__dirname,'index-migration.json'),JSON.stringify({id:'DB-INDEX-MIGRATION',status:'PASS',legacyFailureReproduced:true,manualCreatesAfterMigration:2,duplicateHashRejected:true,legacyIndexRemoved:true},null,2));
  console.log('Index migration and retained hash uniqueness verified.');
 }finally{if(conn.name!==name||!/^gradesense_qa_[a-f0-9]{16}$/.test(name))throw new Error('Cleanup refused');await conn.dropDatabase();await conn.close();}
})().catch(e=>{console.error(e.name);process.exitCode=1;});
