const fs=require('node:fs'),path=require('node:path');
const s=JSON.parse(fs.readFileSync(path.join(__dirname,'private-session.json'))),base=`http://localhost:${s.port}`,rows=[];
(async()=>{
 const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(s.credentials.teacher)});const token=(await login.json()).token;
 for(const [id,url,options,expected] of [
  ['HTTP-EMPTY-LOGIN','/api/auth/login',{method:'POST'},401],
  ['HTTP-EMPTY-REGISTER','/api/auth/register',{method:'POST'},400],
  ['HTTP-INVALID-JSON','/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{broken'},400],
  ['HTTP-INVALID-PROFILE-UPLOAD','/api/auth/profile-image',(()=>{const f=new FormData();f.append('profileImage',new Blob(['harmless'],{type:'application/octet-stream'}),'file.exe');return {method:'PUT',headers:{Authorization:'Bearer '+token},body:f};})(),400],
 ]) {const r=await fetch(base+url,options);const d=await r.json();rows.push({id,url,expected,actual:r.status,status:r.status===expected?'PASS':'FAIL',message:d.message});}
 fs.writeFileSync(path.join(__dirname,(process.argv[2]||'baseline')+'-http.json'),JSON.stringify(rows,null,2));console.log(rows.map(x=>({id:x.id,status:x.status,actual:x.actual})));process.exitCode=rows.some(x=>x.status==='FAIL')?1:0;
})().catch(e=>{console.error(e.name);process.exitCode=1;});
