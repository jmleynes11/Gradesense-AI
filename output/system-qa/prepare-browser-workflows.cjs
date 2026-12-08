const fs=require('node:fs'),path=require('node:path');
const s=JSON.parse(fs.readFileSync(path.join(__dirname,'private-session.json'))),base=`http://localhost:${s.port}`;
(async()=>{let token;
 async function api(method,url,body){const r=await fetch(base+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(`Fixture setup HTTP ${r.status}`);return d;}
 token=(await api('POST','/api/auth/login',s.credentials.teacher)).token;
 const subject=await api('POST','/api/subjects',{name:'Browser Workflow Science',code:'BROWSERFLOW'});
 await api('POST',`/api/subjects/${subject._id}/students`,{studentId:s.credentials.student.id});
 const assessment=await api('POST','/api/assessments',{title:'Browser End-to-End Assessment',subjectRef:subject._id,assessmentType:'quiz',dueDate:new Date(Date.now()+86400000),durationMinutes:5,instructions:'Select the unit of electric current.'});
 await api('POST','/api/questions',{assessment:assessment._id,type:'multiple_choice',text:'Which unit measures electric current?',choices:['Ampere','Volt','Ohm','Watt'],answerKey:'Ampere',points:5});
 await api('POST',`/api/assessments/${assessment._id}/publish`,{});
 const game=await api('POST','/api/quiz-games',{title:'Browser End-to-End Game',subjectRef:subject._id,timePerQuestion:2,randomizeQuestions:false,randomizeChoices:false});
 await api('POST',`/api/quiz-games/${game._id}/questions`,{questionText:'Which unit measures electric current?',choices:['Ampere','Volt','Ohm','Watt'],correctAnswer:'A'});
 await api('POST',`/api/quiz-games/${game._id}/publish`,{});
 fs.writeFileSync(path.join(__dirname,'browser-fixtures.json'),JSON.stringify({subject:subject._id,assessment:assessment._id,game:game._id,student:s.credentials.student.id},null,2));console.log('Browser workflow fixtures ready.');
})().catch(e=>{console.error(e.name,e.message);process.exitCode=1;});
