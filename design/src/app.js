/* ---------- drawing ----------
   A redraw updates the page in place instead of replacing it: an element that stays keeps its transitions,
   so chevrons turn, colours fade and tabs slide the way they do in Orca. */
const key=n=>n.nodeType==1?n.dataset.f||n.dataset.body||n.dataset.s||n.id||'':'';
function sync(o,n){if(o.nodeType!=1){if(o.nodeValue!=n.nodeValue)o.nodeValue=n.nodeValue;return}
 if(o.nodeName=='svg'){if(o.outerHTML!=n.outerHTML)o.replaceWith(n);return}
 for(const{name}of[...o.attributes])if(!n.hasAttribute(name))o.removeAttribute(name);for(const{name,value}of n.attributes)if(o.getAttribute(name)!=value)o.setAttribute(name,value);
 const v=o.nodeName=='INPUT'?n.getAttribute('value')||'':o.nodeName=='TEXTAREA'?n.textContent:null;morph(o,n);if(v!=null&&o.value!=v)o.value=v}
function morph(o,n){const by=new Map([...o.children].filter(key).map(c=>[key(c),c]));let a=o.firstChild;
 for(const b of[...n.childNodes]){const k=key(b);let m=k?by.get(k):a&&!key(a)&&a.nodeName==b.nodeName&&(a.nodeType!=1||a.getAttribute('class')?.split(' ')[0]==b.getAttribute('class')?.split(' ')[0])?a:null;
  if(!m||m.nodeName!=b.nodeName){o.insertBefore(b,a);continue}if(k)by.delete(k);if(m===a)a=a.nextSibling;else o.insertBefore(m,a);sync(m,b)}
 while(a){const x=a.nextSibling;a.remove();a=x}}
const paint=(id,h)=>{const t=document.createElement('template');t.innerHTML=h;morph($(id),t.content)};
function vTabs(){const open=S.tasks.filter(t=>t.d!=null&&!t.done).length,l=agents(),hot=METS().find(m=>m.lv),un=unread(WEEKS[0]),first=S.scn=='first';
 const w=l.some(x=>x[1].state=='wait'||waits(x[0]).length),dot=c=>`<i class="dot" style="--c:var(${c})"></i>`,n=v=>`<span class="n">${v}</span>`;
 // Name, mark, and what the mark says.
 const t={session:['Session',...l.length?[dot(w?'--warni':'--good'),w?'an agent needs you':'no agent needs you']:['','']],tasks:['Tasks',...first?['','']:[n(open),open+' open']],machine:['Machine',...hot?[dot('--warni'),`${hot.n} at ${hot.v}%`]:['','']],reads:['Reads',...first?['','']:[n(un),un+' unread']]};
 return`<div class="ptabs" role="tablist" aria-label="Views">${Object.keys(t).map(k=>`<button role="tab" data-tp="${k}" data-f="tp-${k}" aria-selected="${S.tp==k}" tabindex="${S.tp==k?0:-1}"${t[k][2]?` aria-label="${t[k][0]}, ${t[k][2]}"`:''}${/dot/.test(t[k][1])?' '+tip(t[k][2][0].toUpperCase()+t[k][2].slice(1)):''}>${t[k][0]}${t[k][1]}</button>`).join('')}</div>`}
const NAMES={session:'Session',tasks:'Tasks',machine:'Machine',reads:'Weekly reads'};
const sec=k=>`<section class="sec" data-k="${k}" data-s="${k}" role="tabpanel" aria-label="${NAMES[k]}"><div class="in">${V[k]()}</div></section>`;
function chart(el,a,c,o={}){const W=el.clientWidth,H=el.clientHeight,l=28,b=16,hi=o.max||Math.ceil(Math.max(...a)*1.3/10)*10,N=(o.n||a.length)-1,x=i=>l+i/N*(W-l-4),y=v=>5+(1-v/hi)*(H-b-7);
 const pts=a.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ');
 el.innerHTML=`<svg aria-hidden="true">`+[0,hi/2,hi].map(v=>`<line x1="${l}" x2="${W-4}" y1="${y(v)}" y2="${y(v)}" stroke="var(--fill)"/><text x="${l-6}" y="${y(v)+4}" text-anchor="end">${v}</text>`).join('')+`<polygon fill="${c}" opacity=".13" points="${l},${y(0)} ${pts} ${x(a.length-1)},${y(0)}"/><polyline fill="none" stroke="${c}" stroke-width="1.75" points="${pts}"/>`+(o.to?`<line x1="${x(a.length-1)}" y1="${y(a.at(-1))}" x2="${x(N)}" y2="${y(o.to)}" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 4"/>`:'')+`<text x="${l}" y="${H-2}">${o.a||'10 min ago'}</text><text x="${W-4}" y="${H-2}" text-anchor="end">${o.b||'Now'}</text><g class="cu"></g></svg>`;
 el.onpointermove=e=>{const r=el.getBoundingClientRect(),i=Math.max(0,Math.min(a.length-1,Math.round((e.clientX-r.left-l)/(W-l-4)*N)));el.querySelector('.cu').innerHTML=`<line x1="${x(i)}" x2="${x(i)}" y1="5" y2="${H-b}" stroke="var(--mut)"/><circle cx="${x(i)}" cy="${y(a[i])}" r="3.5" fill="${c}" stroke="var(--bg)" stroke-width="1.5"/>`;showTip({left:r.left+x(i),width:0,top:r.top+y(a[i])-6,bottom:r.top+y(a[i])},o.say(a[i],i))};
 el.onpointerleave=()=>{el.querySelector('.cu').innerHTML='';hideTip()}}
function charts(){const M=METS();qa('[data-ch]').forEach(e=>{const m=M.find(m=>m.k==e.dataset.ch),a=m.lv?wave(m.v,.4,4):HIST[m.k];chart(e,a,m.lv?'var(--warni)':`var(${m.c})`,{max:m.u=='%'&&m.v>40?100:0,say:(v,i)=>`${Math.round(v)}${m.u=='%'?'':' '}${m.u}, ${i==39?'now':Math.round((39-i)*15.4)+' s ago'}`})});
 qa('[data-q]').forEach(e=>{const q=Q[e.dataset.q];chart(e,qh(q),'var(--ac)',{max:100,n:100,to:q.to,a:q.a,b:q.b,say:(v,i)=>`${Math.round(v)}% used, ${i}% of the time`})})}
function draw(){const ae=document.activeElement,f=ae?.dataset?.f,ss=ae?.selectionStart,bd=qs('.set .bd')?.scrollTop;
 paint('need',vNeed());paint('tabs',vTabs());paint('secs',sec(S.tp));paint('foot',vFoot());paint('over',vSet());drawToast();
 if(bd)qs('.set .bd').scrollTop=bd;
 if(f&&document.activeElement?.dataset?.f!=f){const e=qs(`#orca [data-f="${CSS.escape(f)}"]`);e?.focus({preventScroll:true});if(ss!=null&&e?.setSelectionRange)e.setSelectionRange(ss,ss)}
 // The settings cover the panel: what is under them leaves the tab order, and the focus follows.
 const set=!!S.set,had=$('scroll').inert;$('scroll').inert=$('foot').inert=set;if(set!=had)qs(set?'.set [data-f=back]':'#orca [data-f=set]')?.focus({preventScroll:true});
 hideTip();shell();charts();drawPop()}
const drawToast=()=>{$('toast').innerHTML=S.toast?`<div class="toast" role="status">${ic('check',14,2.2)}<span class="el">${esc(S.toast.t)}</span>${S.toast.u?'<button class="b q" data-a="undo" data-f="undo">'+S.toast.l+'</button>':''}</div>`:''};
function shell(){const n=needs().length+(S.scn=='busy'?S.rq.length:0),o=$('orca');applyTheme();o.style.setProperty('--w',S.w+'px');$('panel').hidden=!S.open;$('other').hidden=!!S.open;
 $('otabs').innerHTML=`<button data-o="0" aria-pressed="${!S.open}" aria-label="Files panel">${ic('folder',16)}</button><button data-o="1" aria-pressed="${!!S.open}" aria-label="Cockpit panel">${ic('gauge',16)}</button><em>${S.open?'Cockpit':'Files'}</em>`;
 $('sb').innerHTML=`<span style="display:flex;gap:5px;align-items:center">${ic('git-branch',12)}main</span><button data-o="1" data-s="status" class="${n?'w':''}" aria-label="Open the cockpit">${ic(n?'user':'gauge',13)}${n?`${n} need${n>1?'':'s'} you`:'Nothing waits'}</button>`}
let tm;function toast(t,u,l='Undo'){S.toast={t,u,l};clearTimeout(tm);tm=setTimeout(()=>{S.toast=null;drawToast()},5000)}

/* ---------- what floats: placed inside the panel, turned over when it lacks room ---------- */
function put(el,r,gap=6,end){const p=$('panel').getBoundingClientRect(),w=el.offsetWidth,h=el.offsetHeight;let x=(end?r.left+r.width-w:r.left+r.width/2-w/2)-p.left,y=(end?r.bottom+gap:r.top-gap-h)-p.top;
 if(end&&y+h>p.height-8)y=Math.max(8,r.top-p.top-gap-h);if(!end&&y<4)y=r.bottom-p.top+gap;el.style.left=Math.max(8,Math.min(x,p.width-w-8))+'px';el.style.top=y+'px'}
function showTip(r,t){const e=$('tip');e.textContent=t;e.hidden=false;put(e,r,6)}
function hideTip(){$('tip').hidden=true}
function drawPop(){const e=$('pop');if(!S.pop){e.hidden=true;return}const a=qs(`#orca [data-f="${CSS.escape(S.pop.a)}"]`),t=popTask();if(!a||!t){S.pop=null;e.hidden=true;return}
 const was=e.hidden,at=e.contains(document.activeElement)?document.activeElement.dataset.set:null;e.hidden=false;const keep=document.activeElement?.matches?.('[data-askq],[data-q2],[data-at],[data-every]');if(!keep)e.innerHTML=POP[S.pop.k](t);else if(S.pop.k=='project')$('pl2').innerHTML=POP.project(t).split('<div id="pl2">')[1].slice(0,-6);
 if(was)e.style.animation='none',e.offsetWidth,e.style.animation='';put(e,a.getBoundingClientRect(),6,true);
 // The focus enters the menu with it, and stays on the same option when the menu is drawn again.
 if(!keep&&(was||at!=null))(at&&e.querySelector(`[data-set="${CSS.escape(at)}"]:enabled`)||e.querySelector('[data-askq],[data-q2],[aria-current=true]')||e.querySelector('.op')).focus({preventScroll:true})}
function setPop(d){const i=d.indexOf(':'),k=d.slice(0,i),v=d.slice(i+1),to=S.pop.to,t=to=='new'?S.nt:to=='ed'?S.ed:S.tasks.find(x=>x.id==to);
 if(k=='m'){S.pop.m=+v;return drawPop()}
 if(k=='w'){S.pop.ws=v;return drawPop()}
 if(k=='r'){S.pop.rep=!S.pop.rep;return drawPop()}
 if(k=='s'){const f=S.pop.a;S.pop=null;t.to=v[0].toUpperCase()+v.slice(1);toast(`Sent to ${v}`);draw();qs(`#orca [data-f="${CSS.escape(f)}"]`)?.focus({preventScroll:true});return}
 if(k=='l'){t.l=t.l.includes(v)?t.l.filter(x=>x!=v):[...t.l,v];return draw()}
 const old={...t};if(k=='d'){t.d=v=='null'?null:+v;if(t.d==null)t.at=t.every=t.rep=undefined}if(k=='e'){t.every=v;t.rep=v?1:0;t.d??=0}if(k=='j'){const[j,s]=v.split('/');t.j=j;t.s=s||undefined}if(k=='p')t.p=+v;
 const f=S.pop.a;S.pop=null;if(to!='new'&&to!='ed')toast(`${k=='e'?(v?'Repeats '+v:'No longer repeats'):t.d==null?'No date':'Moved to '+when(t).toLowerCase()}: ${t.t}`,()=>Object.assign(t,old));draw();qs(`#orca [data-f="${CSS.escape(f)}"]`)?.focus({preventScroll:true})}

/* ---------- events ---------- */
const finish=id=>{const t=S.tasks.find(t=>t.id==id);if(!t||t.done)return;t.done=1;const i=S.tasks.indexOf(t);toast(`Done: ${t.t}`,()=>{t.done=0;if(!S.tasks.includes(t))S.tasks.splice(i,0,t)});setTimeout(()=>{if(t.done){S.tasks=S.tasks.filter(x=>x!=t);draw()}},900)};
const A={edit(d){S.ed={...S.tasks.find(x=>x.id==d.k)};S.nt=null},unedit(){S.ed=null},tsave(){const x=S.tasks.find(x=>x.id==S.ed.id),{typed,...n}=parsed(S.ed);if(!n.t.trim())return;Object.assign(x,n);S.ed=null},del(d){const i=S.tasks.findIndex(x=>x.id==d.k),[x]=S.tasks.splice(i,1);S.ed=null;toast('Deleted: '+x.t,()=>S.tasks.splice(i,0,x))},
 bf(d){S.bf=d.k},pg(d){S.x['bg-'+d.k]=!S.x['bg-'+d.k]},unadd(){S.nt=null},addq(){const o=parsed();if(!o.t)return;const{typed,...n}=o,t={...n,id:Date.now()};S.tasks.push(t);S.tab=t.d==null?'back':'today';S.nt=null;toast(`Added: ${t.t}`,()=>{S.tasks=S.tasks.filter(x=>x!=t)})},
 unpin(d){delete S.pin[d.k]},again(){toast('The classifier decides again at the next prompt')},ext(){toast('Opens in the browser')},file(d){toast(d.say)},all(d){S.x[d.k]=1},grp(d){S.x[d.k]=!S.x[d.k]},unf(){toast('This session no longer follows it')},pause(){S.paused=!S.paused},set(){S.set=JSON.parse(JSON.stringify(S.rules))},back(){S.set=null},save(){S.rules=kept(S.set);S.set=null;toast('Saved. Applies at the next prompt')},undo(){const u=S.toast?.u;S.toast=null;u?.()}};
// The focus enters the card of a task with it, and goes back to its Edit button.
const edits=f=>{const was=S.ed?.id;f();draw();const id=S.ed?.id;if(id==was)return;const e=qs(id?'#orca [data-f=edt]':`#orca [data-f="edit-${was}"]`);e?.focus({preventScroll:true});if(id)e?.setSelectionRange(e.value.length,e.value.length)};
// Folds slide: what follows the button grows from nothing, or shrinks before it goes.
const calm=matchMedia('(prefers-reduced-motion: reduce)');
const bodyOf=b=>b.dataset.tile?qs(`[data-body="${b.dataset.tile}"]`):b.nextElementSibling;
function slide(el,open){const cs=getComputedStyle(el),full={height:el.offsetHeight+'px',paddingTop:cs.paddingTop,paddingBottom:cs.paddingBottom,marginTop:cs.marginTop,marginBottom:cs.marginBottom,borderTopWidth:cs.borderTopWidth,borderBottomWidth:cs.borderBottomWidth,opacity:1},none={height:'0px',borderTopWidth:0,borderBottomWidth:0,paddingTop:0,paddingBottom:0,marginTop:0,marginBottom:0,opacity:0};
 el.style.overflow='hidden';const an=el.animate(open?[none,full]:[full,none],{duration:open?200:180,easing:'cubic-bezier(0,0,.2,1)',fill:open?'none':'forwards'});if(open)an.onfinish=()=>el.style.overflow='';return an.finished.then(()=>an)}
function toggle(b){const{x,tile}=b.dataset,f=b.dataset.f,flip=()=>{if(x)S.x[x]=!S.x[x];else S.tile=S.tile==tile?null:tile;draw()};
 if(calm.matches)return flip();
 if(b.getAttribute('aria-expanded')=='true'){const el=bodyOf(b);if(!el)return flip();b.setAttribute('aria-expanded','false');return slide(el,false).then(an=>{an.cancel();el.style.overflow='';flip()})}
 flip();const n=qs(`#orca [data-f="${CSS.escape(f)}"]`),el=n&&bodyOf(n);if(el)slide(el,true)}
$('orca').addEventListener('click',e=>{const s=e.target.closest('[data-set]');if(s)return setPop(s.dataset.set);if(e.target.closest('#pop'))return;
 const b=e.target.closest('button,a'),had=S.pop?.a;S.pop=null;if(b?.dataset.pop){const[k,to]=b.dataset.pop.split(':'),a=b.dataset.f;if(had!=a)S.pop={k,to,a};return draw()}if(had&&!b)return draw();
 if(S.x.pick&&!e.target.closest('.sel')){if(!b)return toggle(qs('[data-x=pick]'));S.x.pick=0}
 if(!b){if(S.nt&&!S.nt.t.trim()&&!e.target.closest('.cmp')){S.nt=null;draw()}return}const d=b.dataset;if(b.tagName=='A')e.preventDefault();
 if(d.o!=null)S.open=+d.o;else if(d.x||d.tile)return toggle(b);
 else if(d.ag){S.sel=d.ag;S.pr=null;S.x.pick=0;toast('Shows its terminal')}
 else if(d.warm)S.warm=d.warm;else if(d.pin){const[k,m]=d.pin.split('|');S.pin[k]=m}else if(d.done)finish(d.done);else if(d.art){S.reads[d.art]=1;toast('Opens the article in the browser')}else if(d.wk!=null){const was=S.wk;S.wk=d.wk===''?null:+d.wk;draw();$('scroll').scrollTop=0;qs(`#orca [data-f="wk-${S.wk==null?WEEKS[was].w:'back'}"]`)?.focus({preventScroll:true});return}else if(d.tp){S.tp=d.tp;ctl()}else if(d.goto){const x=agents().find(([,g])=>g.title==d.goto);if(x){S.sel=x[0];S.tp='session'}else toast('Shows it in Orca')}else if(d.to){S.tp=d.to}else if(d.lk)toast(d.lk=='file'?"Opens in Orca's editor":"Opens in Orca's browser");else if(d.rq){const[id,v]=d.rq.split('|'),r=S.rq.find(r=>r.id==id);if(v=='fix'){openReply('rq-'+id);return}S.rq=S.rq.filter(x=>x!=r);toast(`${v=='ok'?'Approved':'Refused'}: ${r.a}`)}else if(d.reply){openReply(d.reply);return}else if(d.send){sendReply(d.send);return}else if(d.tab){S.tab=d.tab;draw();$('scroll').scrollTop=0;return}else if(d.by)S.by=d.by;
 else if(d.need){if(d.need=='ask'){S.sel='idx';S.solved.ask=1;toast('Shows the terminal of search-index')}else if(d.need=='word'){S.sel='pay';S.solved.word=1;S.tp='session';S.x['pay:tp-2']=1;S.x['g-topics']=1;openReply('pay:tp-2');show('topics','[data-rp="pay:tp-2"]');return}else if(d.need=='lint'||d.need=='e2e'){see(d.need=='lint'?66:128);return}else if(d.need=='tasks'){S.tab='today';S.tp='tasks';S.x['g-t-late']=S.x['g-t-now']=1;draw();show('tasks');return}else finish(d.need.slice(5))}
 else if(d.del){const[k,i]=d.del.split(':');S.set[k].splice(i,1)}else if(d.add){S.set[d.add].push('');draw();$(`r-${d.add}-${S.set[d.add].length-1}`).focus();return}
 else if(d.a)return edits(()=>A[d.a]?.(d));else return;draw()});
const openReply=k=>{S.replying=k;draw();qs(`#orca [data-rp="${k}"]`)?.focus({preventScroll:true})},closeReply=k=>{S.replying=null;S.draft[k]='';draw();qs(`#orca [data-reply="${k}"]`)?.focus({preventScroll:true})};
const sendReply=k=>{const t=(S.draft[k]||'').trim();if(!t)return;if(k.startsWith('rq-')){S.rq.find(r=>'rq-'+r.id==k).fix=t;S.draft[k]='';S.replying=null;toast('Correction sent to the session');draw();qs(`#orca [data-f="${k}-fix"]`)?.focus({preventScroll:true});return}S.sent[k]=t;S.draft[k]='';S.replying=null;if(k=='pay:tp-2')S.solved.word=1;toast('Reply sent to the session');draw();qs(`#orca [data-reply="${k}"]`)?.focus({preventScroll:true})};
const parse=v=>{const o={t:v,p:0,l:[]};o.t=o.t.replace(/(^|\s)p([1-3])(?=\s|$)/i,(_,a,n)=>(o.p=+n,a)).replace(/(^|\s)#(\w+)/,(m,a,l)=>{const j=Object.keys(PRJ).find(k=>k.toLowerCase()==l.toLowerCase());return j?(o.j=j,a):m}).replace(/(^|\s)@(\w+)/g,(m,a,l)=>LAB[l]?(o.l.push(l),a):m).replace(/(^|\s)(today|tomorrow)(?=\s|$)/i,(_,a,w)=>(o.d=/today/i.test(w)?0:1,a)).replace(/(^|\s)(\d\d?):(\d\d)(?=\s|$)/,(m,a,h,n)=>+h<24&&+n<60?(o.at=h*60+ +n,o.d??=0,a):m).replace(/\s+/g,' ').trim();return o};
$('orca').addEventListener('input',e=>{const el=e.target,d=el.dataset;if('rp' in d){S.draft[d.rp]=el.value;el.nextElementSibling.disabled=!el.value.trim()}
 else if('ct' in d){const n=S.ed||S.nt;n.t=el.value;n.typed=1;$('nc').innerHTML=chips(parsed(n),n.id?'ed':'new');$('qh').innerHTML=hintOf(n);$('qs').disabled=!parsed(n).t.trim()}
 else if('cn' in d)(S.ed||S.nt).n=el.value;
 else if('q2' in d){S.pop.q=el.value;drawPop()}
 else if('at' in d){const m=el.value.match(/^(\d\d?):(\d\d)$/),to=S.pop.to,t=to=='new'?S.nt:to=='ed'?S.ed:S.tasks.find(x=>x.id==to);if(m&&+m[1]<24&&+m[2]<60){t.at=m[1]*60+ +m[2];t.d??=0;draw()}else if(!el.value){t.at=undefined;draw()}}
 else if(d.ru){const[k,i]=d.ru.split(':');S.set[k][i]=el.value;AC.i=0;drawAC(el);sayRule(el);$('pv').innerHTML=pv(S.set);const bad=setBad(S.set),same=setSame(S.set);$('sv').disabled=bad||same;$('sm').textContent=setNote(same,bad)}});
/* ---------- suggestions under a rule ---------- */
const AC={i:0,o:null,el:null};
function sayRule(el){const q=said(el.value),wait=AC.el==el&&AC.o?.list.length,s=el.closest('.ru').querySelector('small'),er=q.er&&!q.wait&&!wait;el.setAttribute('aria-invalid',!!er);s.className=er?'er':'';s.textContent=wait&&q.er?'':q.er||q.say;const h=el.previousElementSibling;h.innerHTML=lit(el.value);h.scrollLeft=el.scrollLeft}
function closeAC(){const el=AC.el;$('ac').hidden=true;AC.el=AC.o=null;if(el?.isConnected){el.setAttribute('aria-expanded','false');el.removeAttribute('aria-activedescendant');sayRule(el)}}
function drawAC(el){const o=offers(el.value,el.selectionStart),b=$('ac');if(!o.list.length){if(AC.el)closeAC();return}
 AC.el=el;AC.o=o;AC.i=Math.min(AC.i,o.list.length-1);let g;b.innerHTML=o.list.map((x,i)=>`${x.g!=g?`<h5 role="presentation">${g=x.g}</h5>`:''}<div class="op" role="option" id="ac-${i}" data-i="${i}" aria-selected="${i==AC.i}" style="--c:${x.c||'var(--mut)'}">${ic(x.i,14)}<span>${esc(x.v.replace(/^[@#]"?|"$/g,''))}</span>${x.n?`<span class="e">${esc(x.n)}</span>`:''}</div>`).join('');
 b.hidden=false;el.setAttribute('aria-expanded','true');el.setAttribute('aria-activedescendant','ac-'+AC.i);
 const p=$('panel').getBoundingClientRect(),r=el.getBoundingClientRect(),c=drawAC.c??=document.createElement('canvas').getContext('2d');c.font=getComputedStyle(el).font;
 const pre=el.value.slice(0,o.from),x=r.left-p.left+5+c.measureText(pre).width+7*(pre.split(' ').length-1)-el.scrollLeft-8,down=p.bottom-r.bottom-12,up=r.top-p.top-12,over=down<200&&up>down;b.style.maxHeight=Math.min(280,over?up:down)+'px';
 b.style.left=Math.max(8,Math.min(x,p.width-b.offsetWidth-8))+'px';b.style.top=(over?r.top-p.top-6-b.offsetHeight:r.bottom-p.top+6)+'px';
 const s=b.querySelector('[aria-selected=true]');if(AC.i)s.scrollIntoView({block:'nearest'});else b.scrollTop=0}
function takeAC(i){const{el,o}=AC,v=o.list[i].v+' ',at=el.selectionStart,end=at+el.value.slice(at).match(/^\S*\s?/)[0].length;el.setRangeText(v,o.from,end,'end');el.focus();el.dispatchEvent(new Event('input',{bubbles:true}))}
$('ac').addEventListener('pointerdown',e=>e.preventDefault());$('ac').addEventListener('click',e=>{const b=e.target.closest('.op');if(b)takeAC(+b.dataset.i)});
$('orca').addEventListener('keydown',e=>{if(e.target.dataset?.ru==null)return;const n=AC.o?.list.length,k=e.key;
 if(!n){if(k=='ArrowDown'){AC.i=0;drawAC(e.target);e.preventDefault()}else if(k=='Enter')e.target.blur();return}
 if(k=='ArrowDown'||k=='ArrowUp'){AC.i=(AC.i+(k=='ArrowDown'?1:n-1))%n;drawAC(e.target)}else if(k=='Enter'||k=='Tab'&&!e.shiftKey)takeAC(AC.i);else if(k=='Escape')closeAC();else return;e.preventDefault();e.stopImmediatePropagation()},true);
$('orca').addEventListener('focusin',e=>{if(e.target.dataset?.ru!=null){AC.i=0;setTimeout(()=>document.activeElement==e.target&&drawAC(e.target))}});
$('orca').addEventListener('focusout',e=>{if(e.target.dataset?.ru!=null&&AC.el==e.target)closeAC()});
$('orca').addEventListener('scroll',e=>{const t=e.target;if(t.dataset?.ru!=null)t.previousElementSibling.scrollLeft=t.scrollLeft;else if(t.id!='ac'&&AC.el)drawAC(AC.el)},true);
$('orca').addEventListener('focusin',e=>{if(e.target.id=='qa'&&!S.nt){S.nt={t:'',p:0,l:[],j:'Inbox',d:null};S.ed=null;draw()}});
$('orca').addEventListener('keydown',e=>{if(e.target.dataset?.tp&&/^Arrow(Left|Right)$/.test(e.key)){const l=qa('.ptabs button'),n=l[(l.indexOf(e.target)+(e.key=='ArrowLeft'?l.length-1:1))%l.length];n.click();n.focus();return}
 if(e.target.dataset?.rp&&e.key=='Escape'){e.stopPropagation();closeReply(e.target.dataset.rp);return}
 if(e.target.dataset?.rp&&e.key=='Enter'&&!e.shiftKey){e.preventDefault();sendReply(e.target.dataset.rp);return}
 if(e.target.dataset?.ct!=null&&e.key=='Enter'){e.preventDefault();e.target.blur();edits(A[S.ed?'tsave':'addq'])}
 if(e.key=='Escape'){if(S.pop){const f=S.pop.a;S.pop=null;draw();qs(`#orca [data-f="${CSS.escape(f)}"]`)?.focus()}else if(S.set){S.set=null;draw()}else if(S.x.pick)toggle(qs('[data-x=pick]'));else if(S.nt||S.ed){document.activeElement.blur();edits(()=>S.nt=S.ed=null)}}});
$('orca').addEventListener('focusout',e=>{const k=e.target.dataset?.rp;if(k)setTimeout(()=>{if(S.replying==k&&!(S.draft[k]||'').trim()&&!document.activeElement?.closest?.('.rpl')){S.replying=null;draw()}},120)});
let tt;const tipOn=e=>{const t=e.target.closest?.('[data-tip]');clearTimeout(tt);if(e.target.closest?.('[data-ch],[data-q]'))return;if(!t){hideTip();return}tt=setTimeout(()=>t.isConnected&&showTip(t.getBoundingClientRect(),t.dataset.tip),e.type=='focusin'?0:350)};
$('orca').addEventListener('pointerover',tipOn);$('orca').addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))tipOn(e)});
$('scroll').addEventListener('scroll',()=>{hideTip();if(S.pop){S.pop=null;draw()}},{passive:true});

/* ---------- a pull request: in and back ---------- */
/* Going in starts at the top, under the tabs; coming back restores the list as it was, with the focus on the row left. */
let was=0;
Object.assign(A,{pgo(d){was=$('scroll').scrollTop;S.pr=+d.k;setTimeout(()=>{$('scroll').scrollTop=$('need').offsetHeight;qs('#orca [data-f=pback]')?.focus({preventScroll:true})})},plog(d){S.x['v-ck']=S.x[`P${d.k}-j0`]=1;A.pgo(d)},
 pback(){const f=`x-${S.sel}:pr${S.pr}`;S.pr=null;setTimeout(()=>{$('scroll').scrollTop=was;qs(`#orca [data-f="${f}"]`)?.focus({preventScroll:true})})}});
/* See why: the pull request, with its row open in the list behind it. */
const see=id=>{S.tp='session';S.pr=null;S.sel=id==66?'idx':'pay';S.x['g-prs']=S.x[`${S.sel}:pr${id}`]=1;draw();A.pgo({k:id});draw()};
$('orca').addEventListener('click',e=>{const t=e.target.closest('[data-tp]')?.dataset.tp;if(t=='session'&&S.tp==t&&S.pr){e.stopImmediatePropagation();A.pback();draw()}},true);

/* ---------- review page ---------- */
const CT=[['scn','Situation',[['busy','Busy'],['quiet','Quiet'],['first','First launch']]],['w','Width',[[340,'340'],[400,'400'],[520,'520']]]];
const ctl=()=>{$('ctl').innerHTML=`<fieldset class="wide"><legend>Orca theme</legend><div class="ths">${THEMES.map(([n,m,o],i)=>{const t={...BASE[m],...o};return`<button data-c="theme:${i}" aria-pressed="${S.theme==i}"><i style="background:${t.background};--a:${t.foreground};--b:${t['muted-foreground']};--d:${accentOf(t,m)}"><u></u></i>${n}</button>`}).join('')}</div></fieldset>`+CT.map(([k,n,o])=>`<fieldset><legend>${n}</legend><div class="seg">${o.map(([v,l])=>`<button data-c="${k}:${v}" aria-pressed="${S[k]==v}">${l}</button>`).join('')}</div></fieldset>`).join('')};
const reset=v=>{S.scn=v;S.solved={};S.rq=RQ0();S.draft={};S.sent={};S.replying=null;S.tasks=T0().filter(t=>v!='quiet'||!due(t)||t.at>NOW);S.set=S.pop=S.nt=S.ed=S.pr=S.toast=null;S.open=1;S.sel='pay';S.tab='today'};
qs('.notes').addEventListener('click',e=>{const b=e.target.closest('[data-c]');if(!b)return;const[k,v]=b.dataset.c.split(':');if(k=='scn')reset(v);else S[k]=isNaN(v)?v:+v;ctl();draw()});
$('parts').innerHTML=PARTS.map(([t,p,k])=>`<li><div><b>${t}</b><p>${p}</p></div><button data-go="${k}" aria-label="Show: ${t}">Show</button></li>`).join('');
qs('.notes').addEventListener('click',e=>{const k=e.target.closest('[data-go]')?.dataset.go;if(!k)return;
 S.set=S.pop=S.nt=S.ed=S.pr=null;if(k=='first')reset('first');else if(S.scn!='busy')reset('busy');if(k=='need')S.solved={};if(k=='rq'){S.rq=RQ0();S.x['rq-r2']=1}S.open=k=='status'?0:1;
 const op=(...g)=>g.forEach(x=>S.x['g-'+x]=1),ses=(...g)=>{S.sel='pay';S.tp='session';op(...g)};
 const F={ctx(){ses();S.x['pay:ctx']=S.x['pay:cp-0']=1},engine(){ses();S.sel='idx';S.x['idx:mod']=1;S.x['idx:pk-0']=1},prs(){ses('prs');S.x['pay:pr128']=S.x['pay:pr128-j0']=S.x['pay:old']=1},pull(){see(128)},left(){ses('left');S.x['pay:lf0']=S.x['pay:tmp']=1},topics(){ses('topics')},subs(){ses('subs');S.x['pay:sb-0']=1},meld(){ses('meld');S.x['pay:cache']=1},tasks(){S.tp='tasks';S.tab='today';op('t-later');S.pop={k:'date',to:'3',a:'date-3'}},compose(){S.tp='tasks';S.nt={t:'Call the garage tomorrow 9:00 #Home p1',p:0,l:[],j:'Inbox',d:null}},machine(){S.tp='machine';S.tile='cpu'},procs(){S.tp='machine';op('procs')},ask(){S.tp='machine';S.tile='mem';ASK.runs={'prog.Browser':{st:'answered',q:'Why does “Browser” use so much memory, and what can I do about it?'}};Object.assign(ASK,{text:null,step:0,to:{k:'new',v:AGENTS[0]}});S.pop={k:'ask',to:'mem.Swap',a:'ak-mem.Swap'}},reads(){S.tp='reads'},quotas(){S.x.q=1},coach(){S.tp='tasks';A.set()}};
 F[k]?.();const sk={compose:'tasks',ctx:'engine',ask:'machine'}[k]??k,pop=S.pop;S.pop=null;ctl();draw();if(k=='rq'){show('need');return}if(k=='pull')return;if(k=='first')$('scroll').scrollTop=0;else if(k!='coach')show(sk,k=='tasks'?'[data-f="date-3"]':'');
 if(innerWidth<=860)$('orca').scrollIntoView();if(pop)setTimeout(()=>{S.pop=pop;draw()},120)});
function show(k,at){const el=qs(`#orca [data-s="${k}"]`);if(!el)return;const s=$('scroll'),a=at&&qs('#orca '+at)||el;if(s.contains(a))s.scrollTop+=a.getBoundingClientRect().top-s.getBoundingClientRect().top-(at?150:48);if(at)return;el.classList.add('hl');setTimeout(()=>el.classList.remove('hl'),1900)}

setInterval(()=>{if(document.hidden)return;S.cache=Math.max(0,S.cache-1);qa('.cd').forEach(c=>c.textContent=Math.floor(S.cache/60)+':'+String(S.cache%60).padStart(2,'0'))},1000);
new ResizeObserver(()=>{charts();drawPop();if(AC.el)drawAC(AC.el)}).observe($('orca'));
self.__S=S;self.__draw=draw;
ctl();draw();
