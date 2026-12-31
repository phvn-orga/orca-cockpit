/* ---------- asking an agent about what the Machine tab shows ----------
   A button on each target, under the pointer or the focus; the menu a task has, where a press sends; the target keeps the agent as a mark. */
const ASK={runs:{},text:'',step:0,type:AGENTS[0]};
const amount=(p,j)=>j==2?p.toFixed(1)+'%':p>=1000?(p/1024).toFixed(1)+' GiB':p+' MiB';
/* What a key names (a domain, `mem.Swap`, `prog.<name>`, `part.<name>|<part>`): its title, its value now, the question made for it. */
function target(key){const[a,...r]=key.split('.'),b=r.join('.'),j=S.by=='cpu'?2:3,use=j==2?'CPU':'memory';
 if(a=='prog'||a=='part'){const[n,q]=b.split('|'),p=PROC.find(p=>p[0]==n);if(!p)return null;const x=q&&p[4].find(x=>x[0]==q),name=p[0]==cur()?.[1].title?'This session':n,it=p[1]=='agent'?`the agent “${n}”`:`“${n}”`;
  return x?{i:'app-window',n:`${q}, ${name}`,v:amount(x[j-1],j),q:`What does “${q}” do in ${it}, and why does it use this much ${use}?`}:{i:p[1]=='agent'?'bot':'app-window',n:name,v:amount(p[j],j),q:`Why does ${it} use so much ${use}, and what can I do about it?`}}
 const m=METS().find(m=>m.k==a),x=b&&m?.b?.find(x=>x[0]==b);if(!m||b&&!x)return null;
 const own={cpu:'What keeps the CPU busy, and is it normal?',mem:'What fills the memory, and what can be freed?',gpu:'What uses the GPU, and is it normal?',net:'Is the network healthy, and what limits it?',disk:'What fills the disk, and what can go?'};
 if(x)return{i:m.i,n:b,v:x[1],q:{Used:own.mem,Swap:'Why is the swap full, and can it be emptied?','Video memory':'What fills the video memory, and can some be freed?','Shared memory':'What uses the shared memory, and can some be freed?'}[b]||`What fills “${b}”, and what can go?`};
 return{i:m.i,n:m.n,v:`${m.v}${m.u=='%'?'':' '}${m.u}`,q:own[a]}}
const RUN={working:['Working','<i class="sp"></i>'],blocked:['Needs you',ic('user',13,2.2)],answered:['Answered',ic('check',13,2.2)]};
const akb=(key,cls)=>{const t=target(key),r=ASK.runs[key],f='ak-'+key;
 return`<button class="akb ${cls}${r?` on ${r.st}`:''}" data-pop="ask:${esc(key)}" data-f="${esc(f)}" aria-expanded="${S.pop?.a==f}" aria-label="${esc(r?`${RUN[r.st][0]}: agent asked about ${t.n}`:`Ask an agent about ${t.n}`)}" ${tip(r?`${RUN[r.st][0]}: ${r.q}`:'Ask an agent')}>${r?RUN[r.st][1]:ic('bot',14)}</button>`};
/* Where it goes: the choices a task has, in the same order, on this machine only. A press sends. */
const way=(k,v,i,small='',dot='')=>`<button class="op" data-do="to" data-k="${k}" data-v="${esc(v)}">${dot?`<i class="dot" style="--c:${dot}"></i>`:''}${ic(i,14)}<span class="el">${esc(k=='ses'?AG[v].title:v)}${small?`<small>${small}</small>`:''}</span></button>`;
const ways=()=>ASK.step
 ?`<button class="op" data-do="back">${ic('chevron-left',14)}<span>New workspace</span></button><hr><h5>Agent</h5>${AGENTS.map(n=>`<button class="op" data-do="type" data-v="${n}" aria-current="${ASK.type==n}">${ic('bot',14)}<span>${n}</span>${ASK.type==n?ic('check',14,2.2):''}</button>`).join('')}<hr><h5>Create in</h5>${['storefront','price-library','search-index'].map(p=>way('ws',p,'folder')).join('')}<button class="op" disabled>${ic('folder',14)}<span class="el">docs-site<small>On another machine</small></span></button>`
 :`<h5>Send to</h5>${agents().filter(([,a])=>a.ws==cur()?.[1].ws).map(([k,a])=>way('ses',k,'bot',`${ST[a.state][1]} · ${a.since}`,ST[a.state][0])).join('')}<hr><h5>New agent</h5>${AGENTS.map(n=>way('new',n,'bot')).join('')}<hr><button class="op" data-do="ws">${ic('git-branch',14)}<span>New workspace</span>${ic('chevron-right',14)}</button>`;
POP.ask=p=>{const t=target(p.to),r=ASK.runs[p.to];
 return`<div class="akh">${ic(t.i,14)}<b class="el">${esc(t.n)}</b><span>${t.v}</span></div>${r&&!ASK.step?`<button class="op" data-do="show"><span class="akm ${r.st}">${RUN[r.st][1]}</span><span class="akl">${esc(r.q)}<small>${RUN[r.st][0]} · show its terminal</small></span>${ic('terminal',14)}</button><hr>`:''}${ways()}${ASK.step?'':`<div class="akq"><textarea data-askq rows="1" placeholder="Or ask something else" aria-label="Ask something else about ${esc(t.n)}">${esc(ASK.text)}</textarea></div>`}`};
function ask(key,k,v){const run=ASK.runs[key]={st:'working',q:ASK.text.trim()||target(key).q};S.pop=null;ASK.text='';
 toast(k=='ses'?`Sent to ${AG[v].title}`:k=='ws'?`New workspace of ${v} started`:`New ${v} agent started`,showAgent,'Show');draw();qs(`#orca [data-f="${CSS.escape('ak-'+key)}"]`)?.focus({preventScroll:true});
 setTimeout(()=>{if(ASK.runs[key]==run){run.st='answered';draw()}},9000)}
const showAgent=()=>{S.pop=null;S.tp='session';toast('Orca shows its terminal')};
$('orca').addEventListener('click',e=>{const b=e.target.closest('[data-do]');
 if(!b){if(e.target.closest('[data-pop^="ask:"]'))Object.assign(ASK,{text:'',step:0});return}
 e.stopImmediatePropagation();const{do:d,k,v}=b.dataset;
 if(d=='to')ask(S.pop.to,k,v);else if(d=='show'){showAgent();draw()}
 else{Object.assign(ASK,{ws:{step:1},type:{type:v},back:{step:0}}[d]);document.activeElement?.blur();drawPop()}},true);
$('orca').addEventListener('input',e=>{if('askq'in e.target.dataset)ASK.text=e.target.value},true);
$('orca').addEventListener('keydown',e=>{if('askq'in(e.target.dataset||{})&&e.key=='Enter'&&!e.shiftKey){e.preventDefault();e.stopImmediatePropagation();if(ASK.text.trim())ask(S.pop.to,'new',AGENTS[0])}},true);
