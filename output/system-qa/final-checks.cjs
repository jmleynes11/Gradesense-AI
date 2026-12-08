const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
require(path.join(root,'backend/node_modules/dotenv')).config({path:path.join(root,'backend/.env'),quiet:true});
const report=fs.readFileSync(path.join(root,'GRADESENSE_AI_SYSTEM_QA_REPORT.md'),'utf8');
for(const heading of ['A. Executive Summary','B. Testing Coverage','C. Test Execution Summary','D. Detailed Bug Report','E. Security Findings','F. Previous Bug Verification','G. Fixes Applied','H. Regression Testing','I. Remaining Issues','J. Final Assessment'])assert.ok(report.includes(heading));
const ledger=JSON.parse(fs.readFileSync(path.join(__dirname,'final-test-ledger.json')));
assert.equal(ledger.counts.total,ledger.counts.passed+ledger.counts.failed+ledger.counts.blocked+ledger.counts.notTested);
assert.equal(ledger.unit.failed,0);assert.equal(ledger.integration.failed,0);
assert.equal(ledger.additionalCases.filter(x=>x.status==='FAIL').length,1);
assert.equal(ledger.additionalCases.find(x=>x.status==='FAIL').id,'AI-SEMANTIC-AMBIGUITY');
assert.equal(fs.existsSync(path.join(__dirname,'private-session.json')),false);
for(const file of ['cleanup-baseline-db.json','cleanup-browser-db.json','cleanup-final-db.json'])assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname,file))).removed,true);
const inventory=JSON.parse(fs.readFileSync(path.join(__dirname,'source-inventory.json')));
for(const file of inventory.files)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file.path),'utf8')).digest('hex'),file.sha256);
assert.ok(inventory.syntaxChecks.every(x=>x.status==='PASS'));
const secrets=['MONGO_URI','JWT_SECRET','OTP_SECRET','RESEND_API_KEY','GROQ_API_KEY','OPENAI_API_KEY'].map(key=>process.env[key]).filter(x=>x&&x.length>=8);
const authentication=/^mongodb(?:\+srv)?:\/\/([^@/]+)@/.exec(process.env.MONGO_URI||'')?.[1];
if(authentication?.includes(':'))secrets.push(decodeURIComponent(authentication.slice(authentication.indexOf(':')+1)));
const findings=[];
for(const file of [...fs.readdirSync(__dirname).filter(x=>/\.(json|log|md|cjs)$/.test(x)).map(x=>path.join(__dirname,x)),path.join(root,'GRADESENSE_AI_SYSTEM_QA_REPORT.md')]){
 const data=fs.readFileSync(file,'utf8');if(secrets.some(secret=>secret.length>=8&&data.includes(secret)))findings.push(path.basename(file));
}
assert.equal(findings.length,0,'Sensitive configured values detected in audit artifacts; inspect locally without printing their contents.');
const result={reportSectionsVerified:true,countsReconciled:true,knownFailureRetained:true,sourceHashesCurrent:true,temporaryCredentialManifestRemoved:true,allThreeQaDatabasesCleanupAcknowledged:true,configuredSecretsFoundInArtifacts:0};
fs.writeFileSync(path.join(__dirname,'final-validation.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
