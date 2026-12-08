const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),dep=n=>require(path.join(root,'backend/node_modules',n));
dep('dotenv').config({path:path.join(root,'backend/.env'),quiet:true});
const mode=process.argv[2]||'quiz',results=[];
function save(){fs.writeFileSync(path.join(__dirname,`live-${mode}.json`),JSON.stringify({at:new Date().toISOString(),results},null,2));}
(async()=>{
 if(mode==='quiz'){
  const {generateQuiz}=require(path.join(root,'backend/services/aiService'));
  const lesson='An electric circuit is a closed path through which electric charge flows. Current is measured in amperes. Voltage is measured in volts. Resistance opposes current and is measured in ohms. Ohm\'s law states that voltage equals current multiplied by resistance. A battery supplies voltage. A switch opens or closes the circuit. A fuse interrupts excessive current. In a series circuit components share one path. Parallel circuits have separate branches.';
  try {const d=await generateQuiz(lesson,{counts:{multiple_choice:3,true_false:1,identification:1,essay:0},difficulty:'easy'});results.push({id:'LIVE-QUIZ',status:'REVIEW_REQUIRED',lesson,questions:d.questions,provider:d.aiStatus});}
  catch(e){results.push({id:'LIVE-QUIZ',status:'BLOCKED',errorType:e.name,code:e.code,httpStatus:e.status});}
 }else if(mode==='essay'){
  const {gradeEssay}=require(path.join(root,'backend/services/aiService'));
  const {question,lessonContent,cases}=require(path.join(root,'backend/utils/essayGradingCases'));
  for(const name of ['correct','incorrect','correct']){
   const c=cases.find(x=>x.name===name);
   const d=await gradeEssay(question.text,c.answer,question.rubric,10,lessonContent,{suggestedAnswer:question.suggestedAnswer});
   results.push({id:`LIVE-ESSAY-${results.length+1}`,case:name,status:d.aiStatus==='graded'?(d.score>=c.expectedMin&&d.score<=c.expectedMax?'PASS':'FAIL'):'BLOCKED',score:d.score,aiStatus:d.aiStatus,aiError:d.aiError,expected:[c.expectedMin,c.expectedMax],feedback:d.feedback,rubricBreakdown:d.rubricBreakdown});save();
  }
 }else if(mode==='email'){
  // Read-only provider configuration check. Does not send any email or change DNS.
  const {Resend}=dep('resend');
  try {const d=await new Resend(process.env.RESEND_API_KEY).domains.list();results.push({id:'LIVE-EMAIL-CONFIG',status:d.error?'BLOCKED':'PASS',providerError:d.error?{name:d.error.name,statusCode:d.error.statusCode}:undefined,verifiedDomainCount:d.data?.data?.filter(x=>x.status==='verified').length??null,deliveryVerified:false});}
  catch(e){results.push({id:'LIVE-EMAIL-CONFIG',status:'BLOCKED',errorType:e.name});}
 }
 save();console.log(JSON.stringify(results.map(({questions,lesson,feedback,rubricBreakdown,...rest})=>rest),null,2));
})().catch(e=>{console.error('Live probe error:',e.name);process.exitCode=1;});
