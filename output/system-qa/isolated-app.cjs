// Temporary QA database only. Never connects the application to its configured user database.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const dep = name => require(path.join(root, 'backend/node_modules', name));
dep('dotenv').config({path:path.join(root,'backend/.env'),quiet:true});
const mongoose=dep('mongoose');
const {fork}=require('node:child_process');
const existing=process.argv.includes('--resume')?JSON.parse(fs.readFileSync(path.join(__dirname,'private-session.json'))):null;
const dbName=existing?.dbName||`gradesense_qa_${crypto.randomBytes(8).toString('hex')}`;
const port=5055;
process.env.MONGO_URI=process.env.MONGO_URI.replace(/^(mongodb(?:\+srv)?:\/\/[^/]+)\/[^?]*/, '$1/'+dbName);
process.env.GROQ_API_KEY='';
process.env.OPENAI_API_KEY='';
const User=require(path.join(root,'backend/models/User'));
const roles=['admin','teacher','student','otherTeacher','otherStudent'];
const credentials=existing?.credentials||{};
let child;
async function startServer() {
  const log=fs.openSync(path.join(__dirname,'server.log'),'a');
  child=fork(path.join(root,'backend/server.js'),[],{cwd:path.join(root,'backend'),env:{...process.env,PORT:String(port),NODE_ENV:'test'},stdio:['ignore',log,log,'ipc'],windowsHide:true});
  await new Promise((resolve,reject)=>{
    const check=async()=>{
      try { const r=await fetch(`http://localhost:${port}/`); if(r.ok)return resolve(); }catch{}
      if(child.exitCode!==null)return reject(new Error('QA server exited'));
      setTimeout(check,300);
    }; check(); setTimeout(()=>reject(new Error('QA server startup timeout')),25000).unref();
  });
}
async function cleanup(){
  if(child) { child.kill(); await new Promise(resolve=>child.once('exit',resolve)); child=null; }
  if(mongoose.connection.readyState) {
    if(!/^gradesense_qa_[a-f0-9]{16}$/.test(mongoose.connection.name)) throw new Error('QA database cleanup refused');
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  fs.rmSync(path.join(__dirname,'private-session.json'),{force:true});
  fs.writeFileSync(path.join(__dirname,'cleanup.json'),JSON.stringify({database:dbName,removed:true,at:new Date().toISOString()},null,2));
}
(async()=>{
  await mongoose.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000});
  for(const role of existing?[]:roles){
    const password=crypto.randomBytes(18).toString('hex');
    const user=await User.create({firstName:'QA',lastName:role,email:`${role.toLowerCase()}@example.invalid`,password,
      role:role.startsWith('other')?role.slice(5).toLowerCase():role,studentNumber:role.toLowerCase().includes('student')?role:'',isActive:true});
    credentials[role]={id:String(user._id),email:user.email,password};
  }
  await startServer();
  fs.writeFileSync(path.join(__dirname,'private-session.json'),JSON.stringify({dbName,port,credentials}));
  fs.writeFileSync(path.join(__dirname,'startup.json'),JSON.stringify({database:dbName,port,health:200,isolated:true,pid:process.pid},null,2));
  console.log('Isolated QA API ready on port '+port+'; private fixture credentials are excluded from reports.');
  process.on('SIGINT',()=>cleanup().then(()=>process.exit()));
  process.on('SIGTERM',()=>cleanup().then(()=>process.exit()));
  let restarting=false;
  const poll=setInterval(async()=>{
    if(restarting)return;
    if(fs.existsSync(path.join(__dirname,'stop-request'))){clearInterval(poll);fs.unlinkSync(path.join(__dirname,'stop-request'));await cleanup();process.exit();}
    if(fs.existsSync(path.join(__dirname,'restart-request'))){
      restarting=true;fs.unlinkSync(path.join(__dirname,'restart-request'));
      child.kill();await new Promise(resolve=>child.once('exit',resolve));child=null;
      await startServer();fs.writeFileSync(path.join(__dirname,'restart.json'),JSON.stringify({database:dbName,restarted:true,at:new Date().toISOString()},null,2));restarting=false;
    }
  },500);
})().catch(async error=>{console.error('QA setup failed:',error.name);await cleanup();process.exit(1);});
