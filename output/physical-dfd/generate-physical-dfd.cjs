const fs = require('node:fs');
const path = require('node:path');
const W=2880,H=2470;
const C={ink:'#18283f',muted:'#56677e',line:'#657c99',blue:'#235cc4',teal:'#087f75',purple:'#7452ac'};
const s=[];
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function text(x,y,v,size=23,color=C.ink,bold=false,center=false){s.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}"${center?' text-anchor="middle"':''}>${esc(v)}</text>`);}
function rect(x,y,w,h,fill='#ffffff',stroke='#c8d5e7',r=0){s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`);}
function line(d,color=C.line,width=2){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`);}
function arrow(d,color=C.line){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3" marker-end="url(#${color===C.blue?'blue':color===C.teal?'teal':color===C.purple?'purple':'gray'})"/>`);}
function label(x,y,lines,color=C.muted,size=21){lines.forEach((v,i)=>text(x,y+i*28,v,size,color));}
function process(x,y,w,h,id,title,details){
 rect(x,y,w,h,'#edf3ff','#a8c0e6',18);
 text(x+22,y+35,id,22,C.blue,true);
 text(x+w/2,y+76,title,28,C.ink,true,true);
 details.forEach((v,i)=>text(x+w/2,y+113+i*29,v,21,C.muted,false,true));
}
function entity(x,y,w,h,title,details){
 rect(x,y,w,h,'#ffffff','#acbcd1');
 text(x+w/2,y+57,title,27,C.ink,true,true);
 details.forEach((v,i)=>text(x+w/2,y+94+i*29,v,21,C.muted,false,true));
}
function store(x,y,w,h,id,title,details){
 rect(x,y,w,h,'#eff8f5','#eff8f5');
 line(`M ${x+w} ${y} H ${x} V ${y+h} H ${x+w}`,C.teal,2.5);
 line(`M ${x+70} ${y} V ${y+h}`,C.teal,2);
 text(x+35,y+43,id,22,C.teal,true,true);
 text(x+95,y+43,title,25,C.teal,true);
 details.forEach((v,i)=>text(x+95,y+80+i*29,v,20,C.muted));
}
s.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI physical data flow diagram</title><desc id="desc">Implementation-level data flows between users, React client, Express services, document and AI processing, reporting, notifications, MongoDB, browser storage, local files, Resend, Groq, and OpenAI.</desc><defs>${[['gray',C.line],['blue',C.blue],['teal',C.teal],['purple',C.purple]].map(([id,color])=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,W,H,'#f8fafd','#f8fafd');
text(65,78,'GradeSense AI — Physical Data Flow Diagram',45,C.ink,true);
text(65,124,'Implementation-level view: processing software, actual storage, transport, and external services',26,C.muted);

// User interaction and persistent browser credentials.
entity(70,220,480,160,'Application users',['Administrator · Teacher · Student']);
process(1110,220,600,160,'1.0','React / Vite browser client',['client/src · Fetch API · AuthContext']);
store(2320,220,480,160,'D0','Browser localStorage',['gradesense_token: full JWT']);
arrow('M 550 270 H 1110',C.blue);
label(610,205,['Credentials; uploads; answers'],C.blue);
arrow('M 1110 350 H 550',C.teal);
label(610,410,['Rendered pages; grades; reports'],C.teal);
arrow('M 1710 270 H 2320',C.blue);
label(1835,235,['Full session JWT'],C.blue);
arrow('M 2320 350 H 1710',C.teal);
label(1835,410,['Saved bearer token'],C.teal);

// Main physical application service and its primary stores/integrations.
process(1110,800,600,240,'2.0','Express application services',[
 'JWT / role checks · routes / controllers',
 'Auth · subjects · assessments · submissions',
 'Quiz games · admin / audit · Mongoose',
 'backend/server.js · /api/*'
]);
entity(70,800,480,240,'Resend email API',[
 'Email delivery service', 'OTP and signup verification links', 'HTTPS · emailService.js'
]);
store(2320,800,480,240,'D1','MongoDB database',[
 'Users; OTP; pending auth; limits',
 'Subjects; assessments; questions',
 'Submissions; sessions; feedback',
 'Games; alerts; audit; report metadata'
]);
arrow('M 1280 380 V 800',C.blue);
label(930,570,['HTTP REST /api','JSON / multipart data','Authorization: Bearer JWT'],C.blue);
arrow('M 1540 800 V 380',C.teal);
label(1570,650,['JSON responses','Downloaded file data'],C.teal);
arrow('M 1110 850 H 550',C.purple);
label(590,800,['Recipient; OTP / link email content'],C.purple);
arrow('M 550 985 H 1110',C.purple);
label(590,1030,['Send acceptance identifier / error'],C.purple);
arrow('M 1710 850 H 2320',C.blue);
label(1780,800,['Identity / academic / result records','Mongoose queries and updates'],C.blue);
arrow('M 2320 985 H 1710',C.teal);
label(1790,1030,['Saved records / query results'],C.teal);

// Service-level physical processes. All execute in the same API process.
process(70,1420,650,220,'3.0','Document + AI services',[
 'Multer · PDF / DOCX / PPTX / TXT extraction',
 'Quiz generation · background essay grading',
 'Validation · Groq / OpenAI provider queues'
]);
process(1110,1420,600,220,'4.0','Report generation',[
 'reportService.js · assessmentReportData',
 'PDFKit: PDF · ExcelJS: XLSX',
 'Teacher-authorized export requests'
]);
process(2150,1420,650,220,'5.0','Notification services',[
 'notificationService.js · reminder timer',
 'Persist student notifications',
 'Socket.IO · JWT-authenticated rooms'
]);
arrow('M 1190 1040 V 1190 H 280 V 1420',C.blue);
label(370,1155,['Lesson files / text; answers; rubric'],C.blue);
arrow('M 520 1420 V 1300 H 1290 V 1040',C.teal);
label(620,1270,['Validated questions; grading results'],C.teal);
arrow('M 1370 1040 V 1420',C.blue);
label(1390,1170,['Report input','Saved result data'],C.blue);
arrow('M 1540 1420 V 1040',C.teal);
label(1570,1320,['PDF / XLSX file data'],C.teal);
arrow('M 1650 1040 V 1190 H 2470 V 1420',C.blue);
label(1900,1155,['Announcement / grade / deadline event data'],C.blue);

// Provider exchange, report file I/O, and notification persistence.
entity(70,1840,650,180,'Groq / OpenAI APIs',[
 'Groq primary · OpenAI eligible fallback',
 'HTTPS · quiz, essay and feedback requests'
]);
store(1110,1840,600,180,'D2','Local filesystem',[
 'backend/uploads/reports/',
 'Generated PDF and XLSX report files'
]);
store(2150,1840,650,180,'D1*','MongoDB database',[
 'Notification records and deduplication keys',
 'User / subject recipients; deadline records'
]);
arrow('M 280 1640 V 1840',C.purple);
label(85,1720,['Lesson / answer /','rubric context'],C.purple);
arrow('M 520 1840 V 1640',C.purple);
label(540,1720,['Questions /','evaluations'],C.purple);
arrow('M 1240 1640 V 1840',C.blue);
label(1120,1720,['PDF / XLSX','file bytes'],C.blue);
arrow('M 1590 1840 V 1640',C.teal);
label(1610,1720,['Report file','bytes'],C.teal);
arrow('M 2300 1640 V 1840',C.blue);
label(2160,1720,['Notification','records'],C.blue);
arrow('M 2640 1840 V 1640',C.teal);
label(2660,1720,['Recipients /','saved alerts'],C.teal);

// Same physical filesystem and browser are repeated to keep long flows readable.
store(70,2200,650,140,'D2*','Local filesystem',[
 'backend/uploads/ · temporary lesson files',
 'Also stores profile photos / supporting files'
]);
process(2150,2200,650,140,'1.0*','React browser notification client',[
 'socket.io-client · student notification panel'
]);
arrow('M 720 1500 H 900 V 2320 H 720',C.blue);
label(920,2070,['Uploaded lesson','file bytes'],C.blue,19);
arrow('M 720 2250 H 790 V 1600 H 720',C.teal);
label(600,2100,['Lesson-file bytes'],C.teal,19);
arrow('M 2150 1540 H 2030 V 2270 H 2150',C.teal);
label(1750,1800,['Socket.IO','notification events'],C.teal);

text(1110,2160,'PHYSICAL DFD KEY',21,C.blue,true);
text(1110,2202,'Rectangle: external entity',22,C.muted);
text(1110,2238,'Rounded rectangle: software process',22,C.muted);
text(1110,2274,'Open-ended store: persistent data',22,C.muted);
text(1110,2310,'Arrow: named physical data flow',22,C.muted);
text(65,2406,'Processes 2.0–5.0 run inside one Node.js API process. * Repeated symbols refer to the same browser, MongoDB database, or filesystem.',22,C.muted);
text(65,2442,'Based on the current repository. Infrastructure hosting and TLS termination are unspecified. Provider HTTPS endpoints are implemented in backend services.',21,C.muted);
s.push('</g></svg>');
fs.writeFileSync(path.join(__dirname,'gradesense-ai-physical-dfd.svg'),s.join('\n'));
console.log(`Created ${W} x ${H} physical DFD SVG.`);
