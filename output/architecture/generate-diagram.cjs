const fs = require('node:fs');
const path = require('node:path');
const out = __dirname;
const c = { ink:'#18283f', muted:'#56677e', line:'#71849c', blue:'#235cc4', teal:'#087f75', purple:'#7452ac' };
const parts = [];
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function rect(x,y,w,h,fill,stroke='#d7e0ec',r=14) { parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`); }
function text(x,y,s,size=20,color=c.ink,weight=400) { parts.push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}">${esc(s)}</text>`); }
function card(x,y,w,h,title,lines,accent=c.blue,fill='#ffffff') {
  rect(x,y,w,h,fill); parts.push(`<rect x="${x}" y="${y+14}" width="4" height="${h-28}" rx="2" fill="${accent}"/>`);
  text(x+20,y+33,title,21,accent,650);
  lines.forEach((s,i)=>text(x+20,y+63+i*25,s,17,c.muted));
}
function arrow(d,color=c.line,dashed=false) { parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" ${dashed?'stroke-dasharray="7 6"':''} marker-end="url(#${color===c.teal?'teal':color===c.purple?'purple':'arrow'})"/>`); }
function label(x,y,s,color=c.muted) { text(x,y,s,15,color,550); }
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1410" viewBox="0 0 1800 1410" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI system architecture</title><desc id="desc">React browser client connects to an Express modular monolith over REST and Socket.IO. The server uses MongoDB, local uploads, Groq with OpenAI fallback, and Resend email. Background tasks run inside the API process.</desc><defs>${[['arrow',c.line],['teal',c.teal],['purple',c.purple]].map(([id,color])=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,1800,1410,'#f8fafd','#f8fafd',0);
text(48,65,'GradeSense AI',40,c.ink,700);
text(48,105,'System architecture · current repository implementation',21,c.muted);
text(1455,65,'SOURCE-BASED VIEW',16,c.muted,650);
text(1455,95,'07 November 2026',17,c.muted);
rect(40,155,360,895,'#eef4ff');
rect(490,155,800,895,'#f0f5fb');
rect(1380,155,380,895,'#f3f0f9');
text(62,195,'01  USERS & BROWSER',17,c.blue,700);
text(512,195,'02  NODE.JS / EXPRESS BACKEND',17,c.blue,700);
text(1402,195,'03  EXTERNAL SERVICES',17,c.purple,700);
card(62,225,316,80,'Administrator',['Users, audit logs, monitoring']);
card(62,320,316,80,'Teacher',['Subjects, quizzes, review, reports']);
card(62,415,316,80,'Student',['Assessments, games, grades']);
parts.push(`<path d="M 378 360 H 390" fill="none" stroke="${c.line}" stroke-width="2.4"/>`);
parts.push(`<path d="M 378 455 H 390" fill="none" stroke="${c.line}" stroke-width="2.4"/>`);
arrow('M 378 265 H 390 V 520 H 220 V 540');
card(62,545,316,220,'React + Vite SPA',[
  'Role-specific dashboards', 'AuthContext + Fetch API', 'JWT stored in localStorage', 'Lesson / answer file uploads', 'client/src'
]);
// Browser request path travels through the left gutter to the API ingress.
arrow('M 378 600 H 443 V 280 H 520');
label(410,475,'REST /api',c.blue);
card(62,810,316,100,'Socket.IO client',['Student notification events','JWT-authenticated connection'],c.teal);
arrow('M 220 765 V 810',c.teal);
card(520,225,730,110,'HTTP API + access controls',[
  'Express routes → controllers → services', 'Bearer JWT · role authorization · validation · upload / rate limits'
]);
arrow('M 885 335 V 375');
card(520,380,350,112,'Teaching & assessment',[
  'Subjects, enrollment, questions', 'Draft → teacher publish → access'
]);
card(900,380,350,112,'Authentication & accounts',[
  'Password → email OTP → JWT', 'Signup email-link verification'
]);
card(520,520,350,112,'Submissions & reports',[
  'Objective scoring, teacher review', 'Analytics · PDF / XLSX exports'
]);
card(900,520,350,112,'Games & notifications',[
  'Quiz attempts and leaderboards', 'Announcements and student alerts'
]);
arrow('M 885 632 V 675');
card(520,680,730,117,'Document processing & AI orchestration',[
  'PDF / DOCX / PPTX / TXT → extract → analyze → generate draft',
  'Rubric-based essay grading · overall feedback · output validation'
]);
card(520,835,350,100,'Socket.IO server',[
  'Authenticated student rooms', 'Persist alert, then emit event'
],c.teal);
arrow('M 378 860 H 520',c.teal);
label(406,842,'events',c.teal);
card(900,835,350,165,'In-process background tasks',[
  'Essay grading / recovery', 'MongoDB-backed grading leases', 'Deadline reminder timer', 'Process-local provider queues'
]);
text(520,1018,'Mongoose models + service-level database access',17,c.ink,600);
text(520,1040,'One API process; logical modules shown within this boundary.',14,c.muted);
card(1402,380,336,112,'Resend email API',[
  'Login OTP delivery', 'Public signup verification links'
],c.purple);
arrow('M 1250 435 H 1402',c.purple);
label(1299,420,'email',c.purple);
card(1402,680,336,100,'Groq API · primary',[
  'Quiz generation, essay grading', 'Assessment feedback'
],c.purple);
card(1402,850,336,100,'OpenAI API · fallback',[
  'Used on eligible primary failures', 'Provider-specific credentials'
],c.purple);
arrow('M 1250 732 H 1402',c.purple);
label(1296,716,'AI calls',c.purple);
arrow('M 1570 780 V 850',c.purple,true);
label(1587,821,'fallback',c.purple);
text(1402,1000,'Provider calls originate on the server.',16,c.muted);
// Both stores belong to the backend; arrows represent service reads/writes.
arrow('M 690 1050 V 1150');
label(708,1110,'read / write');
arrow('M 1100 1050 V 1150');
label(1118,1110,'file I/O');
text(512,1120,'04  PERSISTENCE',17,c.blue,700);
card(490,1155,390,154,'MongoDB via Mongoose',[
  'Users · subjects · assessments', 'Questions · submissions · feedback', 'Games · notifications · audit logs', 'OTP · pending logins · rate limits'
],c.teal,'#effaf7');
card(900,1155,390,154,'Local filesystem',[
  'backend/uploads/', 'Profile photos · supporting files', 'Generated PDF / XLSX reports', 'AI lesson uploads cleaned after use'
],c.teal,'#effaf7');
text(48,1358,'Arrows show principal integrations; responses follow the same connection. Dashed arrow = provider fallback.',17,c.muted);
text(48,1386,'Logical architecture only. Hosting, reverse proxy, TLS termination, and database location are not specified by this repository.',16,c.muted);
parts.push('</g></svg>');
const svg = parts.join('\n');
fs.writeFileSync(path.join(out,'gradesense-ai-architecture.svg'),svg);
fs.writeFileSync(path.join(out,'preview.html'),`<!doctype html><html><head><meta charset="utf-8"><title>GradeSense AI architecture</title><style>html,body{margin:0;width:1800px;height:1410px;overflow:hidden;background:#f8fafd}svg{display:block}</style></head><body>${svg}</body></html>`);
console.log('Created SVG and HTML preview.');
