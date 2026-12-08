const fs = require('node:fs');
const path = require('node:path');
const W=2400,H=1520,CX=1200,CY=850,R=380;
const C={ink:'#18283f',muted:'#56677e',input:'#235cc4',output:'#087f75'};
const svg=[];
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function text(x,y,s,size=23,color=C.ink,bold=false,center=false){svg.push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${bold?700:400}"${center?' text-anchor="middle"':''}>${esc(s)}</text>`);}
function rect(x,y,w,h,fill='#ffffff',stroke='#b8c9df',r=0){svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`);}
function entity(x,y,name,description){rect(x,y,330,160);text(x+165,y+73,name,28,C.ink,true,true);text(x+165,y+112,description,21,C.muted,false,true);}
function edge(x1,y,x2,color){svg.push(`<path d="M ${x1} ${y} H ${x2}" fill="none" stroke="${color}" stroke-width="3" marker-end="url(#${color===C.input?'blue':'teal'})"/>`);}
function boundary(y,side){if(Math.abs(y-CY)>=R)throw new Error('Flow endpoint is outside the process circle');return CX+side*Math.sqrt(R*R-(y-CY)*(y-CY));}
function labels(cx,y,lines,color){lines.forEach((s,i)=>text(cx,y+i*29,s,21,color,false,true));}
svg.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc"><title id="title">GradeSense AI context data flow diagram</title><desc id="desc">A single GradeSense AI process exchanges labeled data with administrators, teachers, students, Groq, OpenAI, and Resend. Internal data stores and subsystems are inside the system boundary and are omitted.</desc><defs>${[['blue',C.input],['teal',C.output]].map(([id,color])=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs><g font-family="Segoe UI,Arial,sans-serif">`);
rect(0,0,W,H,'#f8fafd','#f8fafd');
text(60,75,'GradeSense AI — Context Data Flow Diagram',43,C.ink,true);
text(60,120,'One system process and its external data exchanges',25,C.muted);
text(60,215,'EXTERNAL USERS',19,C.input,true);
text(1200,265,'SYSTEM BOUNDARY',18,C.muted,true,true);
text(2010,215,'EXTERNAL SERVICES',19,C.input,true);
svg.push(`<ellipse cx="${CX}" cy="${CY}" rx="${R}" ry="${R}" fill="#edf3ff" stroke="#235cc4" stroke-width="3"/>`);
text(CX,744,'0',42,C.input,true,true);
text(CX,823,'GradeSense AI',44,C.ink,true,true);
text(CX,876,'System',34,C.ink,true,true);
text(CX,943,'Assessment and grading platform',23,C.muted,false,true);
entity(60,480,'Administrator','System administration');
entity(60,770,'Teacher','Teaching and assessment');
entity(60,1080,'Student','Learning and submissions');
entity(2010,480,'Groq API','Primary AI provider');
entity(2010,770,'OpenAI API','Fallback AI provider');
entity(2010,1080,'Resend','Email service');
// Every exchange crosses the single system boundary. Arrows carry data, not steps.
edge(390,505,boundary(505,-1),C.input);
labels(665,421,['Credentials / OTP codes; user changes','Monitoring queries; restore data'],C.input);
edge(boundary(615,-1),615,390,C.output);
labels(625,656,['Session / OTP email; user records','Audit logs; system status; backups'],C.output);
edge(390,800,boundary(800,-1),C.input);
labels(625,721,['Signup / login data; OTP / link tokens','Lessons; quiz settings; subject rosters','Publication data; grading overrides'],C.input);
edge(boundary(900,-1),900,390,C.output);
labels(625,941,['Auth results; OTP / verification email','Quiz drafts; submissions; analytics','PDF / XLSX reports; game results'],C.output);
edge(390,1110,boundary(1110,-1),C.input);
labels(645,1036,['Signup / login data; OTP / link tokens','Assessment answers; quiz attempts','Assessment and result queries'],C.input);
edge(boundary(1220,-1),1220,390,C.output);
labels(665,1271,['Auth results; OTP / verification email','Available assessments; quiz content','Grades; feedback; notifications'],C.output);
edge(boundary(505,1),505,2010,C.output);
labels(1720,421,['Lesson content; question specifications','Student answers; rubrics; feedback context'],C.output);
edge(2010,615,boundary(615,1),C.input);
labels(1780,656,['Generated questions; rubric evaluations','Assessment feedback; AI error responses'],C.input);
edge(boundary(800,1),800,2010,C.output);
labels(1800,721,['Fallback generation / grading data','Lesson, answer, rubric and feedback context'],C.output);
edge(2010,900,boundary(900,1),C.input);
labels(1800,941,['Generated questions; rubric evaluations','Assessment feedback; AI error responses'],C.input);
edge(boundary(1110,1),1110,2010,C.output);
labels(1750,1036,['Recipient addresses; email content','OTP codes; signup verification links'],C.output);
edge(2010,1220,boundary(1220,1),C.input);
labels(1715,1271,['Email acceptance identifiers','or sending errors'],C.input);
text(60,1436,'Rectangle = external entity     Circle = system process     Arrow = named data flow',22,C.muted);
text(60,1476,'Internal databases, files, components, and background jobs are inside the system boundary and are omitted at context level.',21,C.muted);
svg.push('</g></svg>');
fs.writeFileSync(path.join(__dirname,'gradesense-ai-context-dfd.svg'),svg.join('\n'));
console.log(`Created ${W} x ${H} context DFD SVG.`);
