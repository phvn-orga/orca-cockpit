const ic=(n,s=15,w=1.75)=>`<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const $=i=>document.getElementById(i),qs=s=>document.querySelector(s),qa=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const NOW=18*60+42;
const mm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');

/* ---------- theme: what Orca hands a panel ---------- */
const BASE={dark:{background:'#0a0a0a',foreground:'#f0f0f0',card:'#171717',popover:'#171717','popover-foreground':'#f0f0f0',primary:'#e5e5e5','primary-foreground':'#171717',secondary:'#262626','secondary-foreground':'#f0f0f0',muted:'#262626','muted-foreground':'#acacac',accent:'#404040','accent-foreground':'#f0f0f0',destructive:'#ff6568',border:'#ffffff12',input:'#ffffff26',ring:'#737373',sidebar:'#171717'},
light:{background:'#ffffff',foreground:'#0a0a0a',card:'#ffffff',popover:'#ffffff','popover-foreground':'#0a0a0a',primary:'#171717','primary-foreground':'#fafafa',secondary:'#f5f5f5','secondary-foreground':'#171717',muted:'#f5f5f5','muted-foreground':'#696969',accent:'#f5f5f5','accent-foreground':'#171717',destructive:'#e40014',border:'#e5e5e5',input:'#e5e5e5',ring:'#a1a1a1',sidebar:'#fafafa'}};
THEMES.push(['Invented: plum','dark',{background:'#1d1424',foreground:'#efe6f5',popover:'#291c33','popover-foreground':'#efe6f5',primary:'#e39bd0','primary-foreground':'#2a1026','muted-foreground':'#b3a2c0',accent:'#38274a',border:'#3b2b48',input:'#523d63',ring:'#d77fc0',sidebar:'#170f1d'}],
 ['Invented: sage','light',{background:'#f1f5ee',foreground:'#1b261c',popover:'#fbfdf9','popover-foreground':'#1b261c',primary:'#2f6b45','primary-foreground':'#ffffff','muted-foreground':'#566357',accent:'#dfe8da',border:'#d3dece',input:'#bccbb6',ring:'#2f7d62',sidebar:'#e8eee4'}]);
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const hued=h=>{const c=hex(h);return Math.max(...c)-Math.min(...c)>.18};
// The accent is the theme's own: its focus ring, else its primary. A theme with neither (Orca's defaults) gets the blue Orca marks unread with.
const accentOf=(t,m)=>[t.ring,t.primary].find(hued)||(m=='dark'?'#54a2ff':'#2b7fff');
function applyTheme(){const[,m,o]=THEMES[S.theme],t={...BASE[m],...o},el=$('orca');for(const k in t)el.style.setProperty('--orca-'+k,t[k]);
 el.style.setProperty('--orca-radius','10px');el.style.setProperty('--orca-font-sans','Geist,-apple-system,"Segoe UI",sans-serif');el.style.setProperty('--orca-font-mono','ui-monospace,Menlo,Consolas,monospace');
 el.style.setProperty('--ac',accentOf(t,m));el.classList.toggle('dark',m=='dark')}

/* ---------- invented data ---------- */
const AG={
 pay:{title:'Pay in three parts',pj:'storefront',ws:'pay-in-three-parts',state:'work',now:'Bash',since:'1m 12s',model:'Opus 5.6',effort:'high',size:3,ctx:38,tok:'382k',
  cps:[{at:'17:05',by:'The agent',said:'by the agent',b:412,a:61,m:['Opus 5.6','Haiku 5.5'],why:'Asked for Haiku: what is left is thirty renames.',note:'Decided with the person: three parts, the first one today, no fee line when the fee is zero.\nThe last part takes the rounding, so the total always matches the order (splitAmount in src/payment/split.ts).\nRefund of a partial payment: refund the parts already paid, cancel the others. Not written yet.\nTests: 14 pass in tests/payment, the refund cases are still missing.\nBranch pay-in-three-parts, pull request #128 open as a draft.',next:'Rename Instalment to Part in the thirty files the search listed, then run the payment tests.',fs:['/work/storefront/src/payment/split.ts','/work/storefront/tests/payment/split.test.ts']},{at:'13:40',by:'You',said:'by you',b:356,a:58,m:['Opus 5.6'],note:'Keep the refund rules.',fs:[]},{at:'Tue 16:12',by:'<span class="mu">Unknown</span>',b:298,a:null,m:['Opus 5.6',null],note:'',fs:[]}],
  epic:['#12','Pay in three parts, everywhere',[['Checkout: pay in three parts','storefront #128','run'],['Split a price into parts','price-library #31','ok'],['Guide of the new payment','docs-site #90','wait']]],
  why:'The change spans the payment flow and its tests, and a wrong amount would reach customers.',ewhy:'Several files depend on each other, so the plan needs checking before writing.',
  picks:[['18:31','Opus 5.6','high','The change spans the payment flow and its tests.',3],['17:58','Opus 5.6','medium','The next step only renames a label.',1,'Wanted Haiku 5.5, kept Opus 5.6: 346k tokens in context, over the 40k a switch allows'],['17:12','Opus 5.6','high','The refund rules were still to be decided.',3]],
  subs:[['Review the refund path','Opus 5.6','high','2m 40s','61k','A second reading of money handling calls for the strongest model.'],['Run the payment tests','Haiku 5.5','low','48s','12k','Running a known command and reading its result is light work.'],['Find every price display','Sonnet 5.6','medium','1m 05s','34k','A wide search with some judgement on what counts as a price.']],
  topics:[['Price rounding in the cart','done','Haiku · low',[],['Fixed the rounding','Merged #125'],''],['Instalment schedule','active','Opus · high',['Round the last instalment so the total matches','Cover the refund of a partial payment','Open the pull request'],['Added the schedule to the order','Wrote the tests of the split'],''],['Wording of the payment step','awaiting','Haiku · low',[['Choose between the two labels','“Pay in 3 parts” or “3 payments, the first today”?'],['Say whether the fees line stays','It is empty for most orders. Keep it or hide it?'],'Apply the wording in the three languages'],['Drafted two labels'],''],['Address form crash','waiting','Sonnet · low',['Merge once the checks pass'],['Reproduced the crash','Fixed the empty postcode'],'the checks of #131'],['Refund wording in the emails','waiting','Haiku · low',['Merge once it is approved'],['Opened the pull request'],'a review of #125',{k:'review',pr:'#125',st:'Review requested, 20 min ago'}],['Price audit of the catalogue','waiting','Sonnet · medium',['Fix what they report'],['Started the subagents'],'the three subagents to finish',{k:'agents'}],['Nightly load test','waiting','Haiku · low',['Read the report'],['Started the run'],'the load test running in the cloud',{k:'run',at:'Started 12 min ago'}],['Currency in the exports','waiting','Sonnet · low',['Change the export columns'],[],'the other session to finish the export schema']],
  places:[{n:'storefront',br:'pay-in-three-parts',fs:[['+src/cart/schedule.ts','+src/cart/schedule.test.ts','>src/orders/instalments.ts'],['src/cart/schedule.ts','src/checkout/PaymentStep.tsx','src/checkout/payment-step.css','src/orders/refund.ts','-src/orders/legacy-split.ts'],['+src/cart/rounding.ts']],pr:['#131','Open','main'],ck:'run',t:'3m 10s',jobs:[['Lint','ok','22s'],['Unit tests','ok','1m 31s'],['End-to-end','run','3m 10s'],['Windows build','wait','']]},{n:'price-library',br:'pay-in-three-parts',fs:[[],['src/split.ts',...['da','de','el','en','es','et','fi','fr','ga','hr','hu','it','lt','lv','mt','nl','pl','pt','ro','sk','sl','sv'].map(l=>`locales/${l}/prices.json`)],[]],pr:['#47','Draft','main'],ck:'ok',t:'40s',jobs:[['Unit tests','ok','40s']]},{n:'shop-dotfiles',br:'main',at:'none',fs:[[],['git/ignore'],[]],pr:null,ck:null},{n:'notes',dir:'/home/me/notes',at:'none',fw:['payment-wording.md','fees.md']}],
  tmp:{fs:['/tmp/claude/7f3a/scratchpad/split-check.py','/tmp/claude/7f3a/scratchpad/orders.csv','/tmp/claude/7f3a/scratchpad/orders-rounded.csv','/tmp/pr-131.md'],un:['/tmp/build-preview']},
  use:[['Input','212k'],['Output','96k'],['Cache write','1.1M'],['Cache read','18.4M']],total:'19.8M',cost:'$21.40',cpu:6.2,mem:'1.4 GiB',pn:7},
 idx:{title:'Rebuild the search index',pj:'search-index',ws:'main',state:'wait',now:'Asks a question',since:'4 min',model:'Sonnet 5.6',effort:'medium',size:2,ctx:21,tok:'208k',link:['#64','Index the archived products'],why:'The plan is settled and the remaining work follows it.',ewhy:'Each step is short and checked by the tests.',subs:[],
  held:['Haiku 5.5','208k tokens in context, over the 40k a switch allows',208,40],
  picks:[['18:36','Sonnet 5.6','medium','The remaining work follows the plan.',2,'Wanted Haiku 5.5, kept Sonnet 5.6: 208k tokens in context, over the 40k a switch allows'],['18:10','Sonnet 5.6','medium','The plan is settled.',2]],
  topics:[['Archived products in search','awaiting','Sonnet · medium',[['Choose the languages to index','Which languages should the index cover?'],'Rebuild the index on the staging data'],['Measured the current index size'],'']],
  places:[{n:'search-index',br:'archived-products',fs:[[],['src/index/build.ts','src/index/languages.ts'],[]],pr:['#66','Open','main'],ck:'bad',t:'58s',jobs:[['Lint','bad','14s'],['Unit tests','ok','58s']]}],use:[['Input','88k'],['Output','31k'],['Cache write','420k'],['Cache read','5.2M']],total:'5.7M',cost:'$3.10',cpu:.3,mem:'620 MiB',pn:2},
 doc:{title:'Reorganise the guides',pj:'docs-site',ws:'main',state:'idle',now:'Idle',since:'26 min',model:'Haiku 5.5',effort:'low',size:1,ctx:9,tok:'91k',link:null,why:'Moving pages and fixing links is mechanical.',ewhy:'No decision is left to take.',subs:[],picks:[['18:02','Haiku 5.5','low','Moving pages is mechanical.',1]],
  topics:[['Guides by task','done','Haiku · low',[],['Moved 14 pages','Fixed the links','Merged #22'],'']],places:[{n:'docs-site',br:'main',fs:[[],[],[]],pr:null,ck:null}],use:[['Input','41k'],['Output','18k'],['Cache write','160k'],['Cache read','1.3M']],total:'1.5M',cost:'$0.38',cpu:.1,mem:'480 MiB',pn:1}};
const CTX=[['Messages',244,'--s1'],['System tools',58,'--s3'],['MCP tools',41,'--s5'],['Memory files',21,'--s4'],['Skills',18,'--s2']];
const PRJ={Inbox:['var(--mut)',[]],Home:['var(--s2)',['Garden']],Admin:['var(--s4)',['Suppliers','Taxes']],Projects:['var(--s1)',['Talk']]};
const LAB={flexible:['var(--s3)','Can move to another day'],info:['var(--s1)','To read or know, never blocks'],errand:['var(--s5)','Needs going out']};
const PRI={1:['var(--bad)','Priority 1'],2:['var(--warni)','Priority 2'],3:['var(--s1)','Priority 3'],0:['var(--mut)','No priority']};
const T0=()=>[
 {id:1,t:'Water the plants',at:18*60,rep:1,p:0,j:'Home',l:[],d:0},
 {id:2,t:'Send the supplier the signed quote',n:'The signed copy is in the shared folder.',p:1,j:'Admin',l:[],d:-2},
 {id:9,t:'Return the library books',p:0,j:'Home',l:['errand'],d:-1},
 {id:3,t:'Reply about the workshop date',at:20*60,p:2,j:'Admin',l:[],d:0},
 {id:4,t:'Stretch for ten minutes',at:21*60+30,rep:1,p:0,j:'Home',l:['flexible'],d:0},
 {id:5,t:'Read the release notes',to:'Pay in three parts',p:0,j:'Inbox',l:['info'],d:0},
 {id:10,t:'Book the train for the talk',p:3,j:'Projects',l:[],d:2},
 {id:6,t:'Compare two backup tools',p:3,j:'Projects',l:['info'],d:null},
 {id:7,t:'Sort the photos of the summer',p:0,j:'Home',l:['flexible'],d:null},
 {id:8,t:'Write the talk outline',n:'Three parts, ten minutes each.',p:2,j:'Projects',s:'Talk',l:[],d:null}];
/* What a report really holds: its week, its headline, and for each article a title, a section, whether it is a key read. */
const WEEKS=[
 {w:38,h:'Why tests turn flaky, and what the compiler does with your loops',a:[['A field guide to flaky tests','Testing',1],['How compilers schedule instructions','Systems',1],['Reading a flame graph','Testing'],['A short history of file watchers','Systems'],['What changed in the CSS specs this month','Web platform'],['Designing for interruption','Interfaces']]},
 {w:37,h:'Small databases that outgrow their server',a:[['When one file is enough of a database','Data',1],['Indexes you will never use','Data'],['Keyboard first, mouse second','Interfaces']]},
 {w:36,h:'The cost of a dependency, measured over two years',a:[['Two years of updates, counted','Tooling',1],['Vendoring without regret','Tooling'],['Fonts that load last','Web platform']]},
 {w:35,h:'What a slow build hides',a:[['Profiling a build','Tooling',1],['Caches that lie','Systems']]}];
const GB=(n,u,p,v)=>[n,u,p,v];
const METS=()=>{const dk=S.scn=='busy'?91:72;return[
 {k:'cpu',n:'CPU',i:'cpu',c:'--s1',v:24,u:'%',sub:'20 cores',cores:[62,48,31,22,18,71,12,9,24,33,15,8,41,27,6,11,19,5,13,22],f:[['Load','4.1, 3.6, 2.9'],['Temperature','61 °C'],['Pressure','0.4%']]},
 {k:'mem',n:'Memory',i:'memory-stick',c:'--s2',v:61,u:'%',sub:'38.6 of 63 GiB',b:[GB('Used','38.6 of 63 GiB',61),GB('Swap','0.9 of 8 GiB',11)],f:[['Available','24.7 GiB'],['Pressure','0%']]},
 {k:'gpu',n:'GPU',i:'monitor',c:'--s3',v:8,u:'%',sub:'52 °C',b:[GB('Video memory','1.2 of 4 GiB',30),GB('Shared memory','2.1 of 31 GiB',7)],f:[]},
 {k:'net',n:'Network',i:'wifi',c:'--s5',v:14,u:'ms',sub:'−52 dBm',f:[['Gateway','3 ms, 0% loss'],['Internet','14 ms, 0% loss'],['Signal','Good'],['Link','1.2 Gbit/s'],['Download','2.4 MiB/s'],['Upload','310 KiB/s']]},
 {k:'disk',n:'Disk',i:'hard-drive',c:'--s4',v:dk,u:'%',sub:dk>90?'84 GiB free':'262 GiB free',lv:dk>90?'warn':'',b:[GB('/',dk>90?'862 of 946 GiB':'684 of 946 GiB',dk),GB('/data','1.1 of 3.6 TiB',31)],f:[['Read','1.8 MiB/s'],['Write','6.2 MiB/s']]}]};
const PROC=[['Pay in three parts','agent',6.2,1434,[['claude',2.1,612],['node (test runner)',3.6,540],['git, 4 more',.5,282]]],['Browser','app',5.4,6210,[['Renderer, 31 tabs',3.9,4880],['GPU process',1.1,790],['Network service',.4,540]]],['Database containers','app',3.1,2870,[['postgres',2.4,1910],['search engine',.7,960]]],['Orca','app',2.2,1980,[['Window',1.3,1120],['Terminals',.6,520],['Plugins',.3,340]]],['Rebuild the search index','agent',.3,620,[['claude',.3,620]]],['Reorganise the guides','agent',.1,480,[['claude',.1,480]]]];
const wave=(v,a,j,n=40)=>Array.from({length:n},(_,i)=>i==n-1?v:Math.max(.02,v+a*Math.sin(i*(.5+j*.13)+j)*Math.cos(i*.21)));
const HIST={cpu:wave(24,9,0),mem:wave(61,1.2,1),gpu:wave(8,4,2),net:wave(14,5,3),disk:wave(72,.4,4)};
const Q=[{n:'5 hours',v:42,e:57,r:'Resets 20:50, in 2h 08m',to:73,a:'15:50',b:'20:50',w:.05},{n:'Week',v:53,e:74,r:'Resets Fri 14:00',to:71,a:'Fri 14:00',b:'Fri 14:00',w:.09}];
const qh=q=>Array.from({length:q.e},(_,i)=>{const x=i/(q.e-1);return q.v*Math.min(1,x+q.w*Math.sin(i/6)*(1-x))});
/* Requests for approval: action, target, why it needs the person, what a refusal means, what to read first, session, age. */
const RQ0=()=>[
 {id:'r1',a:'Merge the address form fix',t:'acme/storefront#131',why:'your decision',no:'The branch stays open and the crash stays in production.',l:[['url','storefront/pull/131','https://github.com/acme/storefront/pull/131']],ws:'storefront',at:'12 min ago'},
 {id:'r2',a:'Send the refund wording to the support channel',t:'Support channel',why:'in your name',no:'The team keeps the old wording.',l:[['file','drafts/refund-message.md','docs/drafts/refund-message.md'],['url','help/refunds','https://example.com/help/refunds']],ws:'storefront',at:'9 min ago'},
 {id:'r3',a:'Delete the old index',t:'search-index, products_v1',why:'cannot be undone',no:'It keeps its disk space.',l:[],ws:'search-index',at:'3 min ago'}];
