const fs=require('node:fs');
const path=require('node:path');
const W=3100,H=3510;
const C={ink:'#18283f',muted:'#56677e',blue:'#235cc4',teal:'#087f75',purple:'#7452ac'};
const s=[];
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function text(x,y,v,size=23,color=C.ink,bold=false,center=false){s.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}"${center?' text-anchor="middle"':''}>${esc(v)}</text>`);}
function rect(x,y,w,h,fill='#ffffff',stroke='#c6d4e6',r=0){s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`);}
function line(d,color=C.teal,width=2){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`);}
function edge(d,color=C.blue){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3" marker-end="url(#${color===C.teal?'teal':color===C.purple?'purple':'blue'})"/>`);}
function label(x,y,lines,color=C.muted,size=22){lines.forEach((v,i)=>text(x,y+i*29,v,size,color));}
function entity(x,y,w,h,title,details=[]){rect(x,y,w,h);text(x+w/2,y+58,title,27,C.ink,true,true);details.forEach((v,i)=>text(x+w/2,y+96+i*29,v,22,C.muted,false,true));}
function process(y,id,title,details){
 rect(1120,y,700,200,'#edf3ff','#a8c0e6',18);
 text(1144,y+36,id,23,C.blue,true);
 text(1470,y+80,title,29,C.ink,true,true);
 details.forEach((v,i)=>text(1470,y+119+i*30,v,22,C.muted,false,true));
}
function store(x,y,w,h,id,title,details){
 rect(x,y,w,h,'#eff8f5','#eff8f5');
 line(`M ${x+w} ${y} H ${x} V ${y+h} H ${x+w}`,C.teal,2.5);
 line(`M ${x+75} ${y} V ${y+h}`,C.teal);
 text(x+37,y+44,id,23,C.teal,true,true);
 text(x+96,y+44,title,25,C.teal,true);
 details.forEach((v,i)=>text(x+96,y+84+i*29,v,21,C.muted));
}
function userFlows(y,inLines,outLines){
 edge(`M 510 ${y+60} H 1120`,C.blue);
 label(565,y+15,inLines,C.blue);
 edge(`M 1120 ${y+160} H 510`,C.teal);
 label(565,y+210,outLines,C.teal);
}
function storeFlows(y,inLines,outLines){
 edge(`M 1820 ${y+60} H 2520`,C.blue);
 label(1880,y+15,inLines,C.blue);
 edge(`M 2520 ${y+160} H 1820`,C.teal);
 label(1880,y+210,outLines,C.teal);
}
function externalExchange(y,title,description,request,response){
 // The entity is above its associated process; paired lines carry distinct data.
 entity(1930,y-230,500,140,title,[description]);
 edge(`M 1580 ${y} V ${y-160} H 1930`,C.purple);
 label(1450,y-210,request,C.purple,21);
 edge(`M 1930 ${y-110} H 1710 V ${y}`,C.purple);
 label(1740,y-50,response,C.purple,21);
}
s.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI logical data flow diagram</title><desc id="desc">Six business processes manage accounts and access, subjects and assessments, submission evaluation, quiz games, assessment results and reports, and announcements and notifications. External users, AI services, and an email service exchange named business data with these processes. Logical stores hold accounts, assessments, results, games, and messages.</desc><defs>${[['blue',C.blue],['teal',C.teal],['purple',C.purple]].map(([id,color])=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,W,H,'#f8fafd','#f8fafd');
text(65,78,'GradeSense AI — Logical Data Flow Diagram',46,C.ink,true);
text(65,124,'Business-level decomposition · named data flows · logical data stores',27,C.muted);
text(65,190,'EXTERNAL USERS',20,C.blue,true);
text(1120,190,'BUSINESS PROCESSES',20,C.blue,true);
text(2520,190,'LOGICAL DATA STORES',20,C.teal,true);

// 1.0 Identity, access, user maintenance, and audit inquiry.
const y1=430;
entity(70,y1,440,200,'Administrator / Users',[
 'Administrator · Teacher · Student','Accounts and sign-in'
]);
process(y1,'1.0','Manage accounts and access',[
 'Register and verify accounts; authenticate users',
 'Maintain user access and review account activity'
]);
store(2520,y1,500,200,'D1','Accounts and access',[
 'User profiles and roles','Verification and access records','Account activity / audit records'
]);
userFlows(y1,['Signup / login data; verification codes','User changes; audit inquiries'],['Access result; account details','Verification email; audit information']);
storeFlows(y1,['Account changes; verification state','Access and audit activity'],['Account / role details','Verification state; account history']);
externalExchange(y1,'Email delivery service','Account verification and sign-in',
 ['Recipient and','verification email content'],['Acceptance / sending error']);

// 2.0 Academic administration and teacher-approved publishing.
const y2=900;
entity(70,y2,440,200,'Teacher / Student',[
 'Teacher: academic management','Student: permitted subject access'
]);
process(y2,'2.0','Manage subjects and assessments',[
 'Maintain enrollment; prepare questions and drafts',
 'Review, publish, and provide authorized assessments'
]);
store(2520,y2,500,200,'D2','Academic records',[
 'Subjects and student enrollment','Assessments; questions; rubrics','Publication and deadline details'
]);
userFlows(y2,['Subjects; rosters; lessons; quiz settings','Question edits; publication details; queries'],['Subject details; quiz drafts','Authorized assessment content']);
storeFlows(y2,['Subject / enrollment changes','Questions; rubrics; published assessments'],['Enrollment and assessment records','Question / rubric / availability details']);
externalExchange(y2,'AI assistance service','Question generation',
 ['Lesson content;','question specifications'],['Question drafts / AI errors']);
edge('M 1180 630 V 900',C.teal);
label(805,760,['Authorized account','and role information'],C.teal);

// 3.0 Answers, grading, exceptions, and teacher review.
const y3=1370;
entity(70,y3,440,200,'Student / Teacher',[
 'Student: answer submission','Teacher: grading review'
]);
process(y3,'3.0','Evaluate assessment submissions',[
 'Score objective answers; evaluate essay evidence',
 'Retain unavailable evaluations for teacher review'
]);
store(2520,y3,500,200,'D3','Assessment results',[
 'Submissions and answer records','Scores; rubric evaluations','Review status and feedback'
]);
userFlows(y3,['Student answers; supporting documents','Teacher review / score adjustments'],['Submission receipt; grading status','Answer evaluation and review details']);
storeFlows(y3,['Submitted answers; scores; feedback','Pending review / final grading status'],['Saved submissions; prior results','Teacher adjustments / feedback']);
externalExchange(y3,'AI assistance service*','Essay evaluation and feedback',
 ['Student answer; rubric;','lesson / reference context'],['Evaluations / feedback / AI errors']);
edge('M 1180 1100 V 1370',C.teal);
label(805,1230,['Published questions,','answer keys and rubrics'],C.teal);

// 4.0 Game setup, play, scoring, and rank information.
const y4=1840;
entity(70,y4,440,200,'Teacher / Student',[
 'Teacher: game preparation','Student: game participation'
]);
process(y4,'4.0','Manage quiz games',[
 'Prepare and publish games; accept player answers',
 'Calculate game scores and leaderboard positions'
]);
store(2520,y4,500,200,'D4','Games and attempts',[
 'Quiz games and game questions','Player attempts and answers','Scores and completion details'
]);
userFlows(y4,['Game details; questions; publication data','Player answers; result / leaderboard queries'],['Published game content; attempt results','Teacher game summaries; leaderboards']);
storeFlows(y4,['Game / question changes','Player attempts; answer scores'],['Game availability and questions','Saved attempts and scoring records']);

// 5.0 Result selection and reporting, without implementation or file-format details.
const y5=2310;
entity(70,y5,440,200,'Teacher / Student',[
 'Teacher: reports and analysis','Student: personal results'
]);
process(y5,'5.0','Provide results and reports',[
 'Summarize assessed performance and feedback',
 'Provide permitted grade history and teacher reports'
]);
store(2520,y5,500,200,'D3*','Assessment results',[
 'Submission and assessment history','Final scores; pending review status','Feedback and teacher adjustments'
]);
userFlows(y5,['Result / history requests','Teacher report selection criteria'],['Grades; performance summaries; feedback','Student history; teacher assessment reports']);
edge(`M 2520 ${y5+160} H 1820`,C.teal);
label(1880,y5+210,['Scores; answer evaluations','Grading status; feedback; history'],C.teal);

// 6.0 Business events and persisted, student-facing messages.
const y6=2780;
entity(70,y6,440,200,'Teacher / Student',[
 'Teacher: announcements','Student: messages and alerts'
]);
process(y6,'6.0','Manage announcements and alerts',[
 'Identify recipients; prepare event and deadline alerts',
 'Deliver student messages and maintain read status'
]);
store(2520,y6,500,200,'D5','Messages and alerts',[
 'Announcements and recipients','Student notification records','Read / unread state'
]);
userFlows(y6,['Announcement content; recipients','Message queries; read-status changes'],['Student announcements and notifications','Deadline / grade / game availability alerts']);
storeFlows(y6,['Announcements; recipient alerts','Message read-status updates'],['Saved announcements and notifications','Recipient and read-status records']);

// Repeated logical stores supply the events needed to determine alerts.
store(800,3190,600,160,'D2*','Academic records',[
 'Enrollment; published assessments','Assessment availability and deadlines'
]);
store(1500,3190,600,160,'D3*','Assessment results',[
 'Submission / final grading state','Pending teacher-review status'
]);
store(2200,3190,600,160,'D4*','Games and attempts',[
 'Published game availability','Assigned subject and student audience'
]);
edge('M 1140 3190 V 2980',C.teal);
label(780,3090,['Recipients; publication','and deadline information'],C.teal);
edge('M 1740 3190 V 3090 H 1470 V 2980',C.teal);
label(1440,3120,['Submission /','grading status'],C.teal);
edge('M 2340 3190 V 3050 H 1710 V 2980',C.teal);
label(1910,3115,['Published game / subject details'],C.teal);

text(65,3422,'Rounded rectangle = business process     Rectangle = external entity     Open-ended store = business data     Arrow = named data flow',23,C.muted);
text(65,3460,'* Repeated entities and stores represent the same logical source. Blue and teal distinguish flow directions; purple identifies external service exchanges.',22,C.muted);
text(65,3496,'Based on the current GradeSense AI codebase. Major business data flows are shown; implementation technologies and transport mechanisms are omitted.',21,C.muted);
s.push('</g></svg>');
fs.writeFileSync(path.join(__dirname,'gradesense-ai-logical-dfd.svg'),s.join('\n'));
console.log(`Created ${W} x ${H} logical DFD SVG.`);
