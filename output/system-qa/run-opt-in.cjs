const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');require(path.join(root,'backend/node_modules/dotenv')).config({path:path.join(root,'backend/.env'),quiet:true});
const s=JSON.parse(fs.readFileSync(path.join(__dirname,'private-session.json')));
const uri=process.env.MONGO_URI.replace(/^(mongodb(?:\+srv)?:\/\/[^/]+)\/[^?]*/, '$1/'+s.dbName);
const result=spawnSync(process.execPath,['--test','tests/quizGameFlow.integration.test.js'],{cwd:path.join(root,'backend'),env:{...process.env,MONGO_URI:uri,RUN_QUIZ_GAME_INTEGRATION:'1'},stdio:'inherit',windowsHide:true});process.exitCode=result.status??1;
