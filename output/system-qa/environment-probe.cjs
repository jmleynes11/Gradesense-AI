const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const dep = name => require(path.join(root, 'backend/node_modules', name));
dep('dotenv').config({ path: path.join(root, 'backend/.env'), quiet: true });
const mongoose = dep('mongoose');
(async () => {
  const report = {
    node: process.version,
    configuration: Object.fromEntries(['MONGO_URI','JWT_SECRET','OTP_SECRET','RESEND_API_KEY','EMAIL_FROM','FRONTEND_URL','GROQ_API_KEY','OPENAI_API_KEY','NODE_ENV'].map(key => [key, Boolean(process.env[key]?.trim())])),
    frontendBuildHasApiOverride: Boolean(process.env.VITE_API_URL),
  };
  try { require(path.join(root,'backend/config/otp')).assertOtpConfigured(); report.startupConfiguration = 'valid'; }
  catch (error) { report.startupConfiguration = error.message; }
  try {
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, serverSelectionTimeoutMS: 10000 });
    await mongoose.connection.db.command({ ping: 1 });
    report.database = 'connected; ping verified; no user documents read';
  } catch (error) { report.database = 'blocked'; report.databaseErrorType = error.name; report.databaseErrorCode = error.code || null; }
  finally { await mongoose.disconnect(); }
  fs.writeFileSync(path.join(__dirname,'environment.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
})();
