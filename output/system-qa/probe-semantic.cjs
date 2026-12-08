const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {normalizeQuestion,validateQuestionPayload}=require(path.join(root,'backend/services/questionIntegrityService'));
const original=JSON.parse(fs.readFileSync(path.join(__dirname,'live-quiz-before-fix.json'))).results[0].questions[0];
const reasons=[];let accepted=false;
try {const value=normalizeQuestion(original,0,reasons);if(value){validateQuestionPayload(value);accepted=true;}}catch{}
const result={id:'AI-SEMANTIC-AMBIGUITY',status:accepted?'FAIL':'PASS',expected:'Reject a question with algebraically equivalent correct choices',actual:accepted?'Existing deterministic validation still accepts the original live-generated ambiguous MC item':'Rejected',question:original.text,answerKey:original.answerKey,choices:original.choices,explanation:'V=IR and I=V/R are algebraically equivalent. The stem asks for three quantities while the options are formula statements. Prompt mitigation produced a valid new sample, but does not enforce semantic correctness.'};
fs.writeFileSync(path.join(__dirname,'final-semantic-risk.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({id:result.id,status:result.status,actual:result.actual}));process.exitCode=accepted?1:0;
