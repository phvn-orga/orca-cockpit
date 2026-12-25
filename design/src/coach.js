/* ---------- coach rules, as the mod reads them ---------- */
const DAYS=['sun','mon','tue','wed','thu','fri','sat'];
const DN={sun:'Sunday',mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday'};
const marks=t=>['#'+t.j,...t.l.map(l=>'@'+l)].map(x=>x.toLowerCase());
function rule(src){
 const s=src.trim();if(!s)return{er:'Empty rule: write one or remove the line.'};
 const m=s.match(/^(.*?)(?:\s*\b(from|on|outside)\s+(.+))?$/i);const w=m[1].match(/[@#]"[^"]+"|\S+/g)||[];
 const open=s.match(/\b(from|on|outside)$/i)?.[1].toLowerCase();if(open)return{er:open=='from'?'Then an hour, like from 08:00.':`Then days or hours, like ${open} mon-fri.`,wait:1};
 const say=[],test=[];
 for(const k of w){const l=k.toLowerCase();
  if(/^[@#]./.test(k)){say.push((k[0]=='@'?'labelled ':'in ')+k.slice(1).replace(/"/g,''));test.push(t=>marks(t).includes(l))}
  else if(/^p[1-4]$/.test(l)){say.push('priority '+l[1]);test.push(t=>(t.p||4)==+l[1])}
  else if(l=='recurring'){say.push('recurring');test.push(t=>!!t.rep)}
  else if(l=='once'){say.push('one-off');test.push(t=>!t.rep)}
  else if(l=='timed'){say.push('with an hour');test.push(t=>t.at!=null)}
  else if(l=='untimed'){say.push('without an hour');test.push(t=>t.at==null)}
  else return{er:`“${k}” is not a rule word. Try @label, #project, p1, recurring or timed.`}}
 if(!w.length)return{er:'Say which tasks first, for example recurring.'};
 let when=()=>true,ws='';
 if(m[2]){const kw=m[2].toLowerCase(),a=m[3].trim().toLowerCase();const h=x=>{const y=x.match(/^(\d\d?):(\d\d)$/);return y&&+y[1]<24&&+y[2]<60?+y[1]*60+ +y[2]:null};
  if(kw=='from'){const f=h(a);if(f==null)return{er:`“${m[3]}” is not an hour. Write it as 08:00.`};when=()=>NOW>=f;ws=', from '+mm(f)}
  else{let d=null,r=null,txt=[];for(const q of a.split(/\s+/)){const dd=q.match(/^([a-z]{3})(?:-([a-z]{3}))?$/),hh=q.split('-');
    if(dd&&DN[dd[1]]&&(!dd[2]||DN[dd[2]])){const A=DAYS.indexOf(dd[1]),B=dd[2]?DAYS.indexOf(dd[2]):A;d=x=>A<=B?x>=A&&x<=B:x>=A||x<=B;txt.push(DN[dd[1]]+(dd[2]?' to '+DN[dd[2]]:''))}
    else if(hh.length==2&&h(hh[0])!=null&&h(hh[1])!=null){const A=h(hh[0]),B=h(hh[1]);r=x=>x>=A&&x<B;txt.push(mm(A)+' to '+mm(B))}
    else return{er:`“${q}” is not a day or a range of hours. Try mon-fri or 08:00-18:00.`}}
   const inn=(!d||d(3))&&(!r||r(NOW));when=()=>kw=='on'?inn:!inn;ws=(kw=='on'?', only ':', except on ')+txt.join(', ')}}
 return{say:'Tasks '+say.join(', ')+ws,hit:t=>test.every(f=>f(t))&&when()}}
const due=t=>t.d!=null&&t.d<=0;
function blocks(t,R=S.rules){if(!due(t))return null;if(t.at!=null&&NOW<t.at&&(t.d==0||t.rep))return null;
 const ex=R.except.find(r=>rule(r).hit?.(t));if(ex)return{ex};const b=R.block.find(r=>rule(r).hit?.(t));return b?{b}:null}
const held=t=>!!blocks(t)?.b,isB=t=>!S.paused&&held(t);


/* ---------- writing a rule: words light up as they are understood, and the next ones are offered ---------- */
const WORDS=[['recurring','Repeats','repeat'],['once','Does not repeat','repeat'],['timed','Has an hour','clock'],['untimed','No hour','clock']];
const RWHEN=[['from','From an hour on','clock'],['on','Only on these days or hours','calendar'],['outside','Except on these days or hours','calendar']];
const named=(c,n)=>c+(/[\s,]/.test(n)?`"${n}"`:n);
/* The word under the caret, and what the coach would accept there. Nothing it would reject is offered. */
function offers(text,at){
 const from=at-text.slice(0,at).match(/(?:[@#]"[^"]*|\S)*$/)[0].length,q=text.slice(from,at).toLowerCase(),before=text.slice(0,from).toLowerCase().match(/[@#]"[^"]*"|\S+/g)||[],
  k=before.findIndex(w=>/^(from|on|outside)$/.test(w)),out=[],has=w=>before.includes(w),add=(g,v,n,i,c)=>out.push({g,v,n,i,c});
 if(k>=0){const rest=before.slice(k+1),hours=rest.some(w=>/^\d/.test(w));
  if(!hours){if(before[k]=='from'){const h=q.match(/^\d{1,2}/)?.[0];(h&&+h<24?[`${h.padStart(2,'0')}:00`,`${h.padStart(2,'0')}:30`]:['08:00','09:00','12:00','14:00','18:00']).forEach(x=>add('From',x,'','clock'))}
   else{if(!rest.length)[['mon-fri','Monday to Friday'],['sat-sun','Weekend']].forEach(x=>add('Days',x[0],x[1],'calendar'));[1,2,3,4,5,6,0].forEach(d=>has(DAYS[d])||add('Days',DAYS[d],DN[DAYS[d]],'calendar'));['08:00-18:00','09:00-12:00','14:00-18:00'].forEach(x=>add('Hours',x,'','clock'))}}
 }else{
  const rep=has('recurring')||has('once'),tim=has('timed')||has('untimed');
  if(before.length)RWHEN.forEach(w=>add('When',...w));
  WORDS.forEach(w=>{if(w[2]=='repeat'?!rep:!tim)add('Tasks',...w)});
  if(!before.some(w=>w[0]=='#'))Object.keys(PRJ).forEach(p=>add('Projects',named('#',p),'','inbox',PRJ[p][0]));
  Object.keys(LAB).forEach(l=>has('@'+l)||add('Labels',named('@',l),LAB[l][1],'tag',LAB[l][0]));
  if(!before.some(w=>/^p[1-4]$/.test(w)))[1,2,3,4].forEach(p=>add('Priority','p'+p,p==4?'None set':'Priority '+p,'flag',['','var(--bad)','var(--warni)','var(--ac)','var(--mut)'][p]));
 }
 const hit=o=>{const v=o.v.toLowerCase();return v.startsWith(q)||v.startsWith('0'+q)||/^[a-z]/.test(q)&&(v.replace(/^[@#]"?/,'').startsWith(q)||o.n.toLowerCase().startsWith(q))};
 const l=out.filter(hit);return{from,q,list:l.some(o=>o.v.toLowerCase()==q)?[]:l}}
/* The rule again, each understood word on its own ground: it sits under the field, whose text stays on top. */
function lit(text){let w=0;return text.replace(/([@#]"[^"]*"?|\S+)|(\s+)/g,(m,x)=>{if(!x)return m;const l=x.toLowerCase();
 const c=x[0]=='#'?PRJ[Object.keys(PRJ).find(p=>'#'+p.toLowerCase()==l)]?.[0]:x[0]=='@'?LAB[l.slice(1)]?.[0]:/^p[1-4]$/.test(l)?['','var(--bad)','var(--warni)','var(--ac)','var(--mut)'][l[1]]:/^(from|on|outside)$/.test(l)?(w=1,'var(--s2)'):w?(/^\d|^[a-z]{3}(-[a-z]{3})?$/.test(l)?'var(--s2)':0):WORDS.some(y=>y[0]==l)?'var(--ac)':0;
 return c?`<mark style="--c:${c}">${esc(x)}</mark>`:esc(x)})}
