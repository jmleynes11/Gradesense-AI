const fs = require('node:fs');
const path = require('node:path');
const W=2600,H=2850;
const p=[];
const C={ink:'#18283f',muted:'#53647b',line:'#6a7e98',blue:'#235cc4',teal:'#087f75',amber:'#a66a08'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function text(x,y,s,size=23,color=C.ink,bold=false,center=false){p.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}"${center?' text-anchor="middle"':''}>${esc(s)}</text>`);}
function rect(x,y,w,h,fill='#ffffff',stroke='#cad6e6',r=14){p.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" rx="${r}"/>`);}
function box(cx,y,w,h,lines,kind='process'){
 const fill=kind==='end'?'#e5f5f0':'#ffffff',stroke=kind==='end'?C.teal:'#b5c7df';
 rect(cx-w/2,y,w,h,fill,stroke,kind==='end'?h/2:14);
 const gap=29,first=y+h/2-(lines.length-1)*gap/2+8;
 lines.forEach((s,i)=>text(cx,first+i*gap,s,i===0?24:22,i===0?C.ink:C.muted,i===0,true));
}
function diamond(cx,cy,w,h,lines){p.push(`<polygon points="${cx},${cy-h/2} ${cx+w/2},${cy} ${cx},${cy+h/2} ${cx-w/2},${cy}" fill="#fff7e6" stroke="#d6aa5e"/>`);const gap=28;lines.forEach((s,i)=>text(cx,cy-(lines.length-1)*gap/2+8+i*gap,s,23,C.ink,true,true));}
function edge(d,dashed=false,color=C.line){p.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3"${dashed?' stroke-dasharray="9 7"':''} marker-end="url(#arrow)"/>`);}
function label(x,y,s,color=C.muted){text(x,y,s,21,color,true);}
p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI system flowchart</title><desc id="desc">Login and email OTP lead to role dashboards. Administrators manage users and audit logs. Teachers create, review, and publish assessments. Students submit assessments for local and AI grading. Unavailable essay evaluations remain pending teacher review before final results.</desc><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${C.line}"/></marker></defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,W,H,'#f8fafd','#f8fafd',0);
text(65,75,'GradeSense AI — System Flowchart',46,C.ink,true);
text(65,118,'Authentication, role workflows, assessment delivery, grading, and results',26,C.muted);
text(65,180,'SHARED ACCESS FLOW',19,C.blue,true);
// Connectors are drawn before nodes so their endpoints stay clean.
edge('M 1200 225 V 265');
edge('M 1200 350 V 390');
edge('M 1200 550 V 610');label(1220,585,'Yes');
edge('M 1410 470 H 1740');label(1530,450,'No');
edge('M 2270 470 H 2390 V 307 H 1480');
edge('M 1200 710 V 745');
edge('M 1410 825 H 1740');label(1520,805,'No');
edge('M 2270 825 H 2360 V 660 H 1480');
edge('M 1200 905 V 950');label(1220,936,'Yes');
edge('M 1200 1030 V 1070');
edge('M 700 310 H 920');label(724,288,'Then sign in');
box(1200,160,320,65,['Start'],'end');
box(1200,265,560,85,['Enter email and password']);
diamond(1200,470,420,160,['Login checks','passed?']);
box(2005,410,530,120,['Show login error','Check credentials, active status,','and required signup verification']);
box(1200,610,560,100,['Request and enter email OTP','Pending login token · Resend delivery']);
diamond(1200,825,420,160,['OTP valid and','unexpired?']);
box(2005,760,530,130,['Show OTP error','Retry / resend within limits','Sign in again if pending login expires']);
box(1200,950,560,80,['Issue full JWT and load user']);
diamond(1200,1140,420,140,['User role']);
box(400,215,600,190,['New public teacher / student signup','Register and accept required terms','Open emailed verification link','Verify email before signing in']);
// Role swimlanes.
rect(60,1245,680,1525,'#eef4ff','#d3dfef',18);
rect(860,1245,680,1525,'#eef7f5','#cce4df',18);
rect(1800,1245,740,1525,'#f3f0fa','#ded6ed',18);
text(90,1285,'ADMINISTRATOR',21,C.blue,true);
text(890,1285,'TEACHER',21,C.teal,true);
text(1830,1285,'STUDENT',21,'#7452ac',true);
edge('M 990 1140 H 400 V 1320');label(640,1120,'Admin');
edge('M 1200 1210 V 1320');label(1220,1250,'Teacher');
edge('M 1410 1140 H 2170 V 1320');label(1700,1120,'Student');
// Administrator branch.
edge('M 400 1410 V 1480');
edge('M 400 1620 V 1700');
box(400,1320,560,90,['Open admin dashboard']);
box(400,1480,560,140,['Manage users and account access','Review audit logs','Inspect system monitoring']);
box(400,1700,560,90,['Return to dashboard / log out'],'end');
text(100,1880,'FLOWCHART KEY',21,C.blue,true);
box(400,1920,440,80,['Process / system action']);
diamond(400,2110,340,130,['Decision']);
box(400,2240,440,70,['Start / finish'],'end');
text(100,2405,'Assessment path is expanded.',22,C.muted);
text(100,2443,'Quiz games and grade history are',22,C.muted);
text(100,2475,'also available from dashboards.',22,C.muted);
text(100,2540,'Records are saved in MongoDB.',22,C.muted);
text(100,2572,'Uploads and reports use local disk.',22,C.muted);
// Teacher assessment lifecycle.
edge('M 1200 1420 V 1480');
edge('M 1200 1600 V 1660');
edge('M 1200 1780 V 1840');
edge('M 1200 1940 V 2000');
box(1200,1320,560,100,['Manage subjects','Enroll students']);
box(1200,1480,560,120,['Create assessment / questions','Enter manually or supply lesson text','AI upload: PDF / DOCX / PPTX / TXT']);
box(1200,1660,560,120,['Validate questions and save draft','AI: Groq → eligible OpenAI fallback','Generation failure → correct / retry']);
box(1200,1840,560,100,['Review / edit draft','Teacher explicitly publishes']);
box(1200,2000,560,100,['Notify enrolled students','Assessment becomes available']);
// Student assessment lifecycle and availability loop.
edge('M 2170 1420 V 1470');
edge('M 2380 1550 H 2490 V 1370 H 2450');label(2410,1530,'No');
edge('M 2170 1630 V 1690');label(2190,1665,'Yes');
edge('M 2170 1780 V 1840');
edge('M 2170 1940 V 2000');
edge('M 2170 2120 V 2180');
edge('M 2170 2300 V 2340');
box(2170,1320,560,100,['Open student dashboard','Assessments · quiz games · grades']);
diamond(2170,1550,420,160,['Published, enrolled,','and open?']);
box(2170,1690,560,90,['Read instructions / start session']);
box(2170,1840,560,100,['Answer all required questions','Submit assessment']);
box(2170,2000,560,120,['Validate access and submission','Check timing, session, required answers','Reject invalid / duplicate submissions']);
box(2170,2180,560,120,['Save submission and grade answers','Objective: local answer-key scoring','Essay: background AI with fallback']);
diamond(2170,2420,420,160,['All answers','graded?']);
edge('M 2170 2500 V 2570');label(2190,2544,'Yes');
box(2170,2570,560,100,['Save final results and notify student','View grades, feedback, and history']);
edge('M 2170 2670 V 2700');
box(2170,2700,450,65,['Return to dashboard / log out'],'end');
// Published availability and pending teacher review cross-role paths.
edge('M 1480 2050 H 1680 V 1550 H 1960',true);
label(1559,1505,'Available');
edge('M 1960 2420 H 1480');label(1620,2397,'No');
box(1200,2370,560,100,['Keep pending teacher review','Unavailable AI score stays null']);
edge('M 1200 2470 V 2530');
box(1200,2530,560,110,['Teacher reviews / overrides answers','Finalize after all pending essays resolve','Review analytics / export PDF or XLSX']);
edge('M 1480 2585 H 1720 V 2620 H 1890');
text(65,2798,'Based on the current repository. Main assessment lifecycle shown; optional profile and settings actions are omitted.',21,C.muted);
text(65,2830,'Login OTP applies to all roles. Public signup email-link verification applies to newly marked accounts.',21,C.muted);
p.push('</g></svg>');
fs.writeFileSync(path.join(__dirname,'gradesense-ai-system-flowchart.svg'),p.join('\n'));
console.log(`Created ${W} x ${H} flowchart SVG.`);
