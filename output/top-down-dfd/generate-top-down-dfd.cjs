const fs=require('node:fs');
const path=require('node:path');
const W=3800,H=2520;
const C={ink:'#18283f',muted:'#56677e',blue:'#235cc4',teal:'#087f75',purple:'#7452ac'};
const s=[];
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function text(x,y,v,size=23,color=C.ink,bold=false,center=false){s.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}"${center?' text-anchor="middle"':''}>${esc(v)}</text>`);}
function rect(x,y,w,h,fill='#ffffff',stroke='#c6d4e6',r=0){s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`);}
function line(d,color=C.teal,width=2){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`);}
function edge(d,color=C.blue){s.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3" marker-end="url(#${color===C.teal?'teal':color===C.purple?'purple':'blue'})"/>`);}
function label(x,y,lines,color=C.muted,size=20){lines.forEach((v,i)=>text(x,y+i*28,v,size,color));}
function compactLabel(x,y,lines,color,maxChars=16){
 const wrapped=[];
 for(const value of lines){let current='';for(const word of value.split(' ')){if(current && current.length+word.length+1>maxChars){wrapped.push(current);current=word;}else current+=(current?' ':'')+word;}if(current)wrapped.push(current);}
 label(x,y,wrapped,color);
}
function entity(cx,y,title,details){rect(cx-240,y,480,160);text(cx,y+58,title,27,C.ink,true,true);details.forEach((v,i)=>text(cx,y+97+i*28,v,21,C.muted,false,true));}
function process(cx,id,title,details){
 rect(cx-240,850,480,210,'#edf3ff','#a8c0e6',18);
 text(cx-216,886,id,23,C.blue,true);
 text(cx,934,title,26,C.ink,true,true);
 details.forEach((v,i)=>text(cx,977+i*29,v,21,C.muted,false,true));
}
function store(cx,y,id,title,details){
 const x=cx-240,w=480,h=170;
 rect(x,y,w,h,'#eff8f5','#eff8f5');
 line(`M ${x+w} ${y} H ${x} V ${y+h} H ${x+w}`,C.teal,2.5);
 line(`M ${x+70} ${y} V ${y+h}`,C.teal);
 text(x+35,y+43,id,22,C.teal,true,true);
 text(x+92,y+43,title,23,C.teal,true);
 details.forEach((v,i)=>text(x+92,y+82+i*28,v,20,C.muted));
}
const lanes=[
 {cx:360,id:'1.0',actor:'Administrator / Users',actorDetail:['Administrator · Teacher · Student','Accounts and access'],title:'Manage accounts / access',detail:['Verify accounts; authenticate users','Maintain users and account activity'],incoming:['Signup / login data','Verification codes','Account changes'],outgoing:['Access result','Account records','Audit information'],store:'D1',storeTitle:'Accounts and access',storeDetail:['Profiles; roles; verification','Access and audit records'],saved:['Account changes','Verification state','Access / audit data'],loaded:['Profiles and roles','Verification state','Account history']},
 {cx:960,id:'2.0',actor:'Teacher / Student',actorDetail:['Teacher: academic management','Student: assessment access'],title:'Manage subjects / assessments',detail:['Maintain enrollment and questions','Review drafts; publish assessments'],incoming:['Lessons; quiz settings','Subject / roster data','Publication requests'],outgoing:['Quiz drafts','Subject details','Assessment content'],store:'D2',storeTitle:'Academic records',storeDetail:['Subjects; enrollment; questions','Assessments; rubrics; deadlines'],saved:['Enrollment changes','Questions / rubrics','Published assessments'],loaded:['Saved assessments','Question details','Availability / rosters']},
 {cx:1560,id:'3.0',actor:'Student / Teacher',actorDetail:['Student: answer submission','Teacher: grading review'],title:'Evaluate submissions',detail:['Score answers; evaluate essays','Retain pending teacher review'],incoming:['Answers; documents','Teacher review','Score adjustments'],outgoing:['Submission receipt','Evaluation details','Grading status'],store:'D3',storeTitle:'Assessment results',storeDetail:['Submissions; scores; feedback','Review and final grading state'],saved:['Submitted answers','Scores / feedback','Review status'],loaded:['Saved submissions','Teacher adjustments','Prior results']},
 {cx:2160,id:'4.0',actor:'Teacher / Student',actorDetail:['Teacher: game preparation','Student: game participation'],title:'Manage quiz games',detail:['Prepare games; accept answers','Calculate scores and rankings'],incoming:['Game / question data','Player answers','Leaderboard queries'],outgoing:['Game content','Attempt results','Leaderboards'],store:'D4',storeTitle:'Games and attempts',storeDetail:['Games; questions; attempts','Answers; scores; completion'],saved:['Game / question data','Player attempts','Answer scores'],loaded:['Game availability','Saved attempts','Scoring records']},
 {cx:2760,id:'5.0',actor:'Teacher / Student',actorDetail:['Teacher: reports and analytics','Student: personal results'],title:'Provide results / reports',detail:['Summarize performance and feedback','Provide permitted history / reports'],incoming:['Result / history queries','Teacher report criteria'],outgoing:['Grades and feedback','Performance history','Teacher reports'],store:'D3*',storeTitle:'Assessment results',storeDetail:['Final scores; grading status','Evaluations; feedback; history'],saved:null,loaded:['Scores and feedback','Grading status','Assessment history']},
 {cx:3360,id:'6.0',actor:'Teacher / Student',actorDetail:['Teacher: announcements','Student: messages and alerts'],title:'Manage student notifications',detail:['Determine recipients and events','Maintain messages and read status'],incoming:['Announcements','Message queries','Read-status changes'],outgoing:['Student notifications','Deadline / grade alerts','Game availability'],store:'D5',storeTitle:'Messages and alerts',storeDetail:['Announcements; recipients','Notifications; read status'],saved:['Announcements','Recipient alerts','Read-state updates'],loaded:['Saved messages','Recipient records','Read / unread state']},
];
s.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI top-down data flow diagram</title><desc id="desc">A top-down level-one overview. External users are at the top, six business processes in the center, and logical data stores below. Separate arrows show incoming data and returned results. Email and AI service exchanges and the records used to determine student notifications are shown at the bottom.</desc><defs>${[['blue',C.blue],['teal',C.teal],['purple',C.purple]].map(([id,color])=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,W,H,'#f8fafd','#f8fafd');
text(65,78,'GradeSense AI — Top-Down Data Flow Diagram',48,C.ink,true);
text(65,126,'Level 1 overview · external users above · business processes at the center · data stores below',28,C.muted);
text(65,190,'EXTERNAL USERS',21,C.blue,true);
text(850,2130,'EXTERNAL SERVICES',21,C.purple,true);
text(1920,1800,'RECORDS USED TO DETERMINE NOTIFICATIONS',21,C.teal,true);
for(const l of lanes){
 const {cx}=l;
 entity(cx,230,l.actor,l.actorDetail);
 process(cx,l.id,l.title,l.detail);
 store(cx,1550,l.store,l.storeTitle,l.storeDetail);
 edge(`M ${cx-100} 390 V 850`,C.blue);
 compactLabel(cx-280,535,l.incoming,C.blue);
 edge(`M ${cx+100} 850 V 390`,C.teal);
 compactLabel(cx+120,640,l.outgoing,C.teal);
 if(l.saved){edge(`M ${cx-100} 1060 V 1550`,C.blue);compactLabel(cx-280,1225,l.saved,C.blue);}
 edge(`M ${cx+100} 1550 V 1060`,C.teal);
 compactLabel(cx+120,1330,l.loaded,C.teal);
}

// External exchanges go around, rather than through, the process's data store.
function service(cx,title,details,request,response){
 entity(cx,2190,title,details);
 edge(`M ${cx-240} 950 H ${cx-285} V 2235 H ${cx-240}`,C.purple);
 label(cx-265,1875,request,C.purple);
 edge(`M ${cx+240} 2305 H ${cx+285} V 1020 H ${cx+240}`,C.purple);
 label(cx+50,2030,response,C.purple);
}
service(360,'Email delivery service',['Account verification','and login-code delivery'],['Recipient; verification','email content'],['Acceptance /','sending error']);
service(960,'AI assistance service',['Question generation','from supplied lessons'],['Lesson content;','question specifications'],['Generated drafts /','AI errors']);
service(1560,'AI assistance service*',['Essay evaluation','and assessment feedback'],['Student answer; rubric;','lesson / reference data'],['Evaluations /','feedback / AI errors']);

// Input records for the notification process; duplicate IDs refer to existing stores.
store(2160,2190,'D2*','Academic records',['Enrollment; publication','Availability and deadlines']);
store(2760,2190,'D3*','Assessment results',['Submission / grading state','Pending review / final results']);
store(3360,2190,'D4*','Games and attempts',['Published game availability','Assigned subject / audience']);
edge('M 2160 2190 V 1980 H 3660 V 910 H 3600',C.teal);
label(2180,2110,['Enrollment; publication;','deadlines'],C.teal);
edge('M 2760 2190 V 2020 H 3690 V 970 H 3600',C.teal);
label(2780,2110,['Grading and review status'],C.teal);
edge('M 3360 2190 V 2060 H 3720 V 1030 H 3600',C.teal);
label(3380,2110,['Published game details'],C.teal);

text(65,2420,'Rectangle = external entity     Rounded rectangle = process     Open-ended store = business data     Arrow = named data flow',24,C.muted);
text(65,2460,'* Repeated stores and services refer to the same source. Vertical placement organizes the DFD; arrows represent data exchanges, not execution order.',23,C.muted);
text(65,2500,'Based on the current GradeSense AI codebase. Major business flows are shown; each process applies the relevant role and ownership rules.',22,C.muted);
s.push('</g></svg>');
fs.writeFileSync(path.join(__dirname,'gradesense-ai-top-down-dfd.svg'),s.join('\n'));
console.log(`Created ${W} x ${H} top-down DFD SVG.`);
