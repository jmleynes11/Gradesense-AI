const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),dep=n=>require(path.join(root,'backend/node_modules',n));
dep('dotenv').config({path:path.join(root,'backend/.env'),quiet:true});
const sessionPath=path.join(__dirname,'private-session.json'),s=JSON.parse(fs.readFileSync(sessionPath)),mongoose=dep('mongoose'),User=require(path.join(root,'backend/models/User'));
(async()=>{await mongoose.connect(process.env.MONGO_URI,{dbName:s.dbName,autoIndex:false});
 for(const account of Object.values(s.credentials)){const u=await User.findById(account.id);u.password='SyntheticOnlyQA9';await u.save();account.password='SyntheticOnlyQA9';}
 fs.writeFileSync(sessionPath,JSON.stringify(s));await mongoose.disconnect();console.log('Disposable browser fixture accounts prepared.');
})().catch(async e=>{console.error(e.name);await mongoose.disconnect();process.exitCode=1;});
