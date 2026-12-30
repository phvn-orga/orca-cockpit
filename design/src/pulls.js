/* ---------- the pull requests of a session: invented data, its rows, and the view of one ---------- */
P['git-commit']='<circle cx="12" cy="12" r="3"/><path d="M3 12h6"/><path d="M15 12h6"/>';
const E2E=[['m','Running 48 tests using 4 workers'],['','  46 passed, 1 skipped'],['e','  1) tests/e2e/payment.spec.ts:48 › shows the three parts of the total'],['',''],['e','    Error: expect(locator).toHaveCount(expected)'],['','    Locator:  getByTestId("payment-part")'],['','    Expected: 3'],['','    Received: 2'],['',''],['','      47 |   await page.getByLabel("Pay in 3 parts").check()'],['e','    > 48 |   await expect(page.getByTestId("payment-part")).toHaveCount(3)'],['','      49 |   await expect(page.getByTestId("total")).toHaveText("€90.00")'],['',''],['e','  1 failed'],['e','Error: Process completed with exit code 1.']];
const LINT=[['m','> eslint src --max-warnings 0'],['',''],['','/src/index/languages.ts'],['e',"  12:7  error  'fallback' is assigned a value but never used  no-unused-vars"],['',''],['e','✖ 1 problem (1 error, 0 warnings)'],['e','Error: Process completed with exit code 1.']];
const PULLS={
 128:{n:'#128',t:'Pay in three parts',r:'storefront',h:'GitHub',br:'pay-in-three-parts',st:'Open',age:'Opened 2 h ago',up:'Updated 6 min ago',ck:'bad',ws:1,
  d:['The customer can split an order in three payments: the first today, the two others a month apart.','When the total does not divide by three, the last part takes the rounding.'],
  more:'<h3>What changes</h3><ul><li>A new choice on the payment step, off by default.</li><li><code>splitAmount</code> replaces the old split of orders.</li><li>A refund gives back the parts already paid, and cancels the others.</li></ul><h3>How to check it</h3><p>Order for €100.00, choose three parts: €33.33, €33.33 and €33.34.</p>',
  jobs:[['End-to-end','bad','3m 52s',{an:[['Expected 3 payment parts, received 2','tests/e2e/payment.spec.ts',48]],step:'Run the end-to-end tests',tot:'1,835',log:E2E}],['Lint','ok','22s'],['Unit tests','ok','1m 31s'],['Windows build','ok','4m 06s']],
  cm:[['a41f9c2','Refund the parts already paid','6 min ago','Refunding an order in parts gives back what was paid, then cancels the parts to come.'],['7be03d1','Give the rounding to the last part','41 min ago','The three parts always add up to the total of the order.'],['e92c5fa','Add the choice to the payment step','1 h ago',''],['3d10b77','Add the schedule of an order','2 h ago','']],
  fs:[['+','src/cart/schedule.ts',94,0],['+','src/cart/schedule.test.ts',121,0],['','src/checkout/PaymentStep.tsx',58,17],['','src/checkout/payment-step.css',22,4],['','src/orders/refund.ts',47,12],['>','src/orders/instalments.ts',9,3],['-','src/orders/legacy-split.ts',0,60],['+','tests/e2e/payment.spec.ts',61,0]]},
 131:{n:'#131',t:'Accept an address without a postcode',r:'storefront',h:'GitHub',br:'address-postcode',st:'Open',age:'Opened 38 min ago',up:'Updated 4 min ago',ck:'run',ws:1,d:['The address form crashed when the postcode was empty, which some countries allow.'],more:'',
  jobs:[['End-to-end','run','3m 10s'],['Windows build','wait',''],['Lint','ok','22s'],['Unit tests','ok','1m 31s']],cm:[['c08d4e1','Accept an empty postcode','38 min ago','']],fs:[['','src/address/form.ts',11,3],['','src/address/form.test.ts',26,0]]},
 2187:{n:'!2187',t:'Print the instalments on the invoice',r:'billing-api',h:'Azure DevOps',br:'invoice-instalments',st:'Open',age:'Opened 1 h ago',up:'Updated 52 min ago',ck:'ok',ws:1,az:1,d:['The invoice lists the three payments with their dates.'],more:'',
  jobs:[['Build','ok','2m 14s'],['Contract tests','ok','48s']],cm:[['5f2ab90','List the payments under the total','52 min ago',''],['1c77e04','Read the schedule of the order','1 h ago','']],fs:[['','Invoices/InvoiceRenderer.cs'],['+','Invoices/InstalmentTable.cs'],['','Invoices.Tests/InvoiceRendererTests.cs']]},
 47:{n:'#47',t:'Split a price into parts',r:'price-library',h:'GitHub',br:'pay-in-three-parts',st:'Draft',age:'Opened yesterday',up:'Updated 3 h ago',ck:'ok',ws:1,d:['Adds splitAmount, which divides a price without losing a cent.'],more:'',
  jobs:[['Unit tests','ok','40s']],cm:[['90be1f3','Split a price into parts','yesterday','']],fs:[['','src/split.ts',38,6],['+','src/split.test.ts',72,0]]},
 125:{n:'#125',t:'Round prices the same way in the cart',r:'storefront',h:'GitHub',br:'cart-rounding',st:'Merged',age:'Merged yesterday',up:'',ck:'ok',ws:0,d:['The cart and the invoice now round a price the same way.'],more:'',
  jobs:[['Lint','ok','21s'],['Unit tests','ok','1m 28s']],cm:[['b6610da','Share the rounding of a price','yesterday','']],fs:[['','src/cart/rounding.ts',14,31]]},
 66:{n:'#66',t:'Index the archived products',r:'search-index',h:'GitHub',br:'archived-products',st:'Open',age:'Opened 20 min ago',up:'Updated 2 min ago',ck:'bad',ws:1,d:['Archived products can be found again, after the ones on sale.'],more:'',
  jobs:[['Lint','bad','14s',{an:[["'fallback' is assigned a value but never used",'src/index/languages.ts',12]],step:'Run the linter',tot:'14',log:LINT}],['Unit tests','ok','58s']],cm:[['d2e8c15','Index the archived products','20 min ago','']],fs:[['','src/index/build.ts',44,9],['+','src/index/languages.ts',31,0]]}};
/* What each session holds: its pull requests, those merged, and the folders with work in none of them. */
const HOLDS={pay:{prs:[128,131,2187,47],old:[125],left:[{n:'storefront',br:'pay-in-three-parts',cur:1,fs:[['src/orders/refund.ts'],['src/checkout/PaymentStep.tsx'],['+src/cart/rounding.ts']]},{n:'shop-dotfiles',br:'main',at:'none',fs:[[],['git/ignore'],[]]},{n:'notes',dir:'/home/me/notes',at:'none',fw:['payment-wording.md','fees.md']}]},
 idx:{prs:[66],old:[],left:[]},doc:{prs:[],old:[],left:[]}};
S.pr=null;
Object.assign(S.x,{'pay:pr128':1,'pay:pr128-j0':1,'P128-j0':1,'P66-j0':1,'v-ck':1,'v-ds':1,'v-fs':1,'v-cm':1,'g-prs':1,'g-left':1});
PRS.Merged=['var(--s2)','git-merge'];

/* In the quiet situation every check passed. */
const pull=id=>S.scn=='quiet'?{...PULLS[id],ck:'ok',jobs:PULLS[id].jobs.map(j=>[j[0],'ok',j[2]||'2m 05s'])}:PULLS[id];

/* ---------- pieces shared by the preview and the view ---------- */
const lines=(a,m)=>`<span class="lc">${a?`<span class="plus">+${a}</span>`:""}${m?`<span class="minus">−${m}</span>`:""}</span>`;
const totals=p=>p.az?'':lines(p.fs.reduce((s,f)=>s+f[2],0),p.fs.reduce((s,f)=>s+f[3],0));
const many=(n,w)=>`${n} ${w}${n>1?'s':''}`;
const revu=p=>p.ws?`Shows ${p.r} with Source Control open`:`Opens the files on ${p.h}`;
const ckWord=p=>{const bad=p.jobs.filter(j=>j[1]=='bad').length,ok=p.jobs.filter(j=>j[1]=='ok').length;return tag((p.ck=='run'?'<i class="sp" style="width:9px;height:9px;color:inherit"></i>':'')+(bad?`${bad} failed`:p.ck=='run'?`${ok} of ${p.jobs.length}`:'Passed'),CK[p.ck][0])};
/* A failed check, short. The preview gives the errors the forge reports; the view adds the end of the step that failed. The rest is one press away. */
const shortLog=(l,K,id)=>`<div class="jl">${l.an.map((a,i)=>`<button class="an" data-a="file" data-say="Opens ${cut(a[1])[0]} at line ${a[2]}" data-f="${K}an${i}"><b>${esc(a[0])}</b><small>${ic('file-text',12)}<span class="el">${a[1]}:${a[2]}</span></small></button>`).join('')}${id?`<div class="bts"><button class="b" data-a="plog" data-k="${id}" data-f="${K}log">Show the log</button><button class="b q" data-a="ext" data-f="${K}run">${ic('external-link',13)}Open the run</button></div></div>`:`<div class="lgh"><span class="el">${l.step}</span><span>last ${l.log.length} of ${l.tot} lines</span></div><pre class="log" tabindex="0" aria-label="End of the log">${l.log.map(([c,t])=>c?`<span class="${c}">${esc(t)}</span>`:esc(t)).join('\n')}</pre><div class="bts"><button class="b" data-a="file" data-say="Opens the whole log as text" data-f="${K}full">${ic('file-text',13)}Full log</button><button class="b q" data-a="ext" data-f="${K}run">${ic('external-link',13)}Open the run</button></div></div>`}`;
const jobs=(p,K,id)=>`<div class="cks">${p.jobs.map((j,i)=>j[3]?X(`${K}-j${i}`,`${JI[j[1]]}<b class="el" style="font-weight:600">${j[0]}</b><span class="tm">Failed after ${j[2]}</span>${chev}`,shortLog(j[3],`${K}-j${i}`,id),'jb'):`<div class="jb">${JI[j[1]]}<span class="el">${j[0]}</span><span class="mu">${j[2]||'Waiting'}</span></div>`).join('')}</div>`;

/* ---------- the Session view ---------- */
const prRow=(id,k)=>{const p=pull(id),K=`${k}:pr${id}`,[c,i]=PRS[p.st];
 return X(K,`${ic(i,15)}<span><b>${p.t}</b><small>${p.r} ${p.n} · ${p.st}</small></span>${p.st=='Merged'?'<span></span>':ckWord(p)}${chev}`,
 `<div class="det pvw"><p class="ds2">${p.d.join(' ')}</p><div class="fac"><span>${many(p.cm.length,'commit')}</span><span>${many(p.fs.length,'file')}</span>${totals(p)}</div>${jobs(p,K,id)}<div class="bts"><button class="b pri" data-a="pgo" data-k="${id}" data-f="${K}pg">Details</button>${p.ws?`<button class="b" data-a="file" data-say="${revu(p)}" data-f="${K}rv">Review changes</button>`:''}<button class="ib" data-a="ext" data-f="${K}web" aria-label="Open ${p.n} on ${p.h}" ${tip('Open on '+p.h)}>${ic('external-link',14)}</button></div></div>`,'tp prw',`style="--c:${c}"`)};
const leftRow=(p,i,k)=>{const K=`${k}:lf${i}`;
 return X(K,`<span class="l1">${ic('folder',14)}<b class="el">${p.n}</b>${p.cur?tag('current','var(--ac)'):''}${p.fw?`<span class="gc mu">${p.fw.length} written</span>`:counts(p)}${chev}</span><span class="l2">${where(p)}</span>`,`<div class="unf">${files(p,K)}</div>`,'osm')};
function work(k,a){const H=HOLDS[k],bad=H.prs.filter(i=>pull(i).ck=='bad').length;
 const merged=H.old.length?X(k+':old',`Merged<span class="n">${H.old.length}</span>${chev}`,`<div class="more">${H.old.map(i=>prRow(i,k)).join('')}</div>`,'fin'):'';
 const sum=S.x['g-prs']||!bad?'':`<span style="color:var(--bad)">${many(bad,'check')} failed</span>`;
 return[G('prs','Pull requests',H.prs.length,sum,H.prs.map(i=>prRow(i,k)).join('')+merged||'<div class="none">None yet</div>'),
  H.left.length||a.tmp?G('left','Local changes',H.left.length||null,'',H.left.map((p,i)=>leftRow(p,i,k)).join('')+(a.tmp?temps(a.tmp,k+':'):'')):''];}

/* ---------- a pull request, in the place of the session ---------- */
const sect=(k,n,c,sum,body,cls='')=>X('v-'+k,`<b>${n}</b>${c!=null?`<span class="n">${c}</span>`:''}<span class="sum">${sum||''}</span>${chev}`,`<div class="vsb ${cls}">${body}</div>`,'vsh');
const vDesc=p=>`<div class="dsc">${p.d.map(x=>`<p>${x}</p>`).join('')}${p.more}</div>`;
const vFiles=p=>p.fs.map(([m,f,a,b])=>{const[n,d]=cut(f),[l,w,c]=KIND[m];return`<button class="fl${m=='-'?' gone':''}" data-a="file" data-say="${revu(p)}" data-f="P${f}" ${tip(f)} aria-label="${n}, ${w}. ${revu(p)}">${inFile(n,d,c,`${a==null?'':lines(a,b)}<b class="lt"${c?` style="color:var(${c})"`:''}>${l}</b>`)}</button>`}).join('');
const vCommits=(p,id)=>p.cm.map((c,i)=>X(`P${id}-c${i}`,`${ic('git-commit',14)}<span class="el">${c[1]}</span><small>${c[2]}</small>${chev}`,`<div class="cmd">${c[3]?`<p>${c[3]}</p>`:''}<p class="mu"><code>${c[0]}</code></p><div class="bts">${p.ws?`<button class="b" data-a="file" data-say="${revu(p)}" data-f="Pc${i}r">Review changes</button>`:''}<button class="b q" data-a="ext" data-f="Pc${i}w">${ic('external-link',13)}Open on ${p.h}</button></div></div>`,'cmt')).join('');
function vPull(){const id=S.pr,p=pull(id),[c,i]=PRS[p.st],K='P'+id;
 const ck=sect('ck','Checks',p.jobs.length,ckWord(p),jobs(p,K),'ck0'),rest=sect('ds','Description',null,'',vDesc(p))+sect('fs','Files',p.fs.length,totals(p),(p.ws?'':`<div class="nws">The workspace of this branch is gone: its files open on ${p.h}.</div>`)+vFiles(p),'fl0')+sect('cm','Commits',p.cm.length,'',vCommits(p,id),'cm0');
 return`<button class="bk" data-a="pback" data-f="pback" aria-label="Back to the session">${ic('chevron-right',14)}All pull requests</button><header class="vph"><h1>${p.t}</h1><div class="mt">${tag(ic(i,12)+p.st,c)}<span>${p.r} ${p.n}</span><span>${p.up||p.age}</span></div><div class="mt"><span>${ic('git-branch',13)}<span class="el">${p.br} into main</span></span></div><div class="bts">${p.ws?`<button class="b pri" data-a="file" data-say="${revu(p)}" data-f="Prv">Review changes</button>`:''}<button class="b" data-a="ext" data-f="Pweb">${ic('external-link',13)}Open on ${p.h}</button></div></header>${p.ck=='bad'?ck+rest:rest+ck}<div class="end"></div>`}
const vList=V.session;V.session=()=>S.pr?vPull():vList();

