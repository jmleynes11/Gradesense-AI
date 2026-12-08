const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),ev=path.join(root,'GRADESENSE_AI_TESTING_EVIDENCE');
const env=require('../../backend/node_modules/dotenv').parse(fs.readFileSync(path.join(root,'backend/.env')));
const secretValues=Object.entries(env).filter(([k,v])=>/(KEY|SECRET|PASSWORD|MONGO_URI|DATABASE_URL)/i.test(k)&&v.length>=8);
const files=[];
function walk(p){for(const d of fs.readdirSync(p,{withFileTypes:true})){const f=path.join(p,d.name);if(d.isDirectory())walk(f);else if(/\.(json|txt|log|md)$/i.test(d.name))files.push(f);}}
walk(ev);
for(const n of ['GRADESENSE_AI_TEST_EXECUTION_RESULTS.md','GRADESENSE_AI_TESTING_SUMMARY.md','output/qa-report/final-document-text.txt'])files.push(path.join(root,n));
const matches=[];
for(const f of files){const raw=fs.readFileSync(f);let s=raw.toString('utf8');if(raw[0]===255&&raw[1]===254)s=raw.toString('utf16le');if(secretValues.some(([,v])=>s.includes(v)))matches.push(path.relative(root,f));if(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(s))matches.push(path.relative(root,f)+' [JWT shape]');}
const result={timestamp:new Date().toISOString(),textFilesScanned:files.length,configuredSecretValuesChecked:secretValues.length,matchingFiles:matches,secretValuesPrinted:false};
fs.writeFileSync(path.join(ev,'secret-exposure-audit.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
if(matches.length)process.exitCode=1;
