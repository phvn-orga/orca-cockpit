// The panel's style sheet, written against the theme Orca hands the frame.
// Every colour comes from the --orca-* variables, but success and warning,
// which Orca does not hand over: those are its own values, mixed with the
// theme's text. The grammar is that of Orca's Agent History: a group is a band
// with a hairline under it, its rows are flush, and what a row unfolds opens
// inside it.
//
// What moves is what Orca moves: chevrons, the colours of hover and selection,
// folds, what appears on hover. A tab's content, a new order and a value change
// at once.

export const STYLE = `
:root {
  /* The theme's accent, which the panel sets from its focus ring or its primary (panel.ts). */
  --ac: var(--orca-ring);
  /* The ground of Orca's own right panes (Source Control, the file explorer), which the card token is. */
  --bg: var(--orca-card); --fg: var(--orca-foreground); --pop: var(--orca-popover);
  --mut: var(--orca-muted-foreground);
  /* The secondary text on a tinted ground, closer to the text. */
  --mut2: color-mix(in srgb, var(--orca-muted-foreground) 45%, var(--orca-foreground));
  --line: var(--orca-border); --line2: color-mix(in srgb, var(--fg) 20%, transparent);
  --hov: color-mix(in srgb, var(--orca-accent) 62%, transparent);
  --fill: color-mix(in srgb, var(--fg) 9%, transparent);
  --sel: color-mix(in srgb, var(--ac) 14%, transparent);
  --foc: color-mix(in srgb, var(--orca-ring) 70%, var(--fg));
  --head: color-mix(in srgb, var(--fg) 9%, var(--bg)); --body: color-mix(in srgb, var(--fg) 3%, var(--bg));
  --rl: var(--orca-radius); --r: calc(var(--orca-radius) * .8); --rs: calc(var(--orca-radius) * .6);
  --px: 12px; --mo: .15s cubic-bezier(.4, 0, .2, 1); --card: 0 1px 2px rgb(0 0 0 / .06);
  /* --warn is for text, --warni for icons, dots and bars. */
  --good: color-mix(in srgb, #147638 88%, var(--fg)); --warn: color-mix(in srgb, #ca8a04 50%, var(--fg)); --warni: color-mix(in srgb, #ca8a04 90%, var(--fg));
  --bad: color-mix(in srgb, var(--orca-destructive) 88%, var(--fg));
  /* The charts' series: the accent, turned around the wheel. */
  --s1: oklch(from var(--ac) clamp(.46, l, .52) clamp(.1, c, .17) h); --s2: oklch(from var(--ac) .52 clamp(.09, c, .12) calc(h + 285)); --s3: oklch(from var(--ac) .62 clamp(.09, c, .17) calc(h + 50));
  --s4: oklch(from var(--ac) .66 clamp(.12, c, .15) calc(h + 180)); --s5: oklch(from var(--ac) .5 clamp(.1, c, .17) calc(h + 110));
  color-scheme: light;
}
:root.dark {
  /* Orca's popover is the background itself in a black theme, or next to it: what floats is lifted off the background instead. */
  --pop: color-mix(in srgb, var(--fg) 10%, var(--bg)); --body: color-mix(in srgb, var(--fg) 5%, var(--bg));
  --good: color-mix(in srgb, #86efac 86%, var(--bg)); --warn: color-mix(in srgb, #eab308 88%, var(--fg)); --warni: var(--warn);
  --bad: color-mix(in srgb, var(--orca-destructive) 82%, var(--fg));
  --s1: oklch(from var(--ac) clamp(.7, l, .76) clamp(.1, c, .15) h); --s2: oklch(from var(--ac) .78 clamp(.09, c, .12) calc(h + 285)); --s3: oklch(from var(--ac) .74 clamp(.09, c, .13) calc(h + 50));
  --s4: oklch(from var(--ac) .8 clamp(.09, c, .12) calc(h + 180)); --s5: oklch(from var(--ac) .74 clamp(.1, c, .14) calc(h + 110));
  color-scheme: dark;
}
* { box-sizing: border-box; min-width: 0; }
html, body { height: 100%; margin: 0; }
body { overflow: hidden; background: var(--bg); color: var(--fg); font: 400 13px/1.45 var(--orca-font-sans, Geist, system-ui, sans-serif); font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; }
button, input, textarea { font: inherit; color: inherit; }
button { background: none; border: 0; padding: 0; cursor: pointer; text-align: inherit; }
input, textarea { caret-color: var(--ac); }
::placeholder { color: var(--mut); opacity: 1; }
::selection { background: color-mix(in srgb, var(--ac) 35%, transparent); }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--foc); outline-offset: -1px; border-radius: var(--r); }
svg.i { flex: none; display: block; }
.panel { overflow-wrap: break-word; position: relative; height: 100%; display: flex; flex-direction: column; }
/* Neither .scroll nor .sec is positioned, so what covers the whole panel (.set) can be drawn from inside a tab. */
.scroll { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 16px; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--mut) 34%, transparent) transparent; }
.el { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mu { color: var(--mut); }
.need, .pop, .tl, .held, .selc.o, .det, .pd, .gh, .more, :is(.ag, .wo, .qs, button.row, button.pr):hover { --mut: var(--mut2); }
/* On what floats, the theme's accent can be the very ground: hover is a tint of the text there. */
.pop, .selc.o, .acts, .toast { --hov: color-mix(in srgb, var(--fg) 5%, transparent); }

/* Small pieces */
.dot { width: 7px; height: 7px; border-radius: 9px; background: var(--c); flex: none; }
.sp { width: 12px; height: 12px; border-radius: 9px; border: 1.75px solid currentColor; border-right-color: transparent; animation: sp 1s steps(12, end) infinite; flex: none; }
@keyframes sp { to { transform: rotate(360deg); } }
.cv { color: var(--mut); display: flex; flex: none; transition: transform var(--mo); }
[aria-expanded=false] .cv { transform: rotate(-90deg); }
.n { display: inline-grid; place-items: center; height: 17px; min-width: 22px; padding: 0 6px; border: 1px solid var(--line2); border-radius: var(--rs); font-size: 11px; font-weight: 600; background: var(--bg); color: var(--fg); }
.t { display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border-radius: var(--rs); font-size: 11px; font-weight: 550; white-space: nowrap; color: color-mix(in srgb, var(--c, var(--mut)) 40%, var(--fg)); background: color-mix(in srgb, var(--c, var(--fg)) 12%, transparent); }
:is([aria-expanded=true], .gh) .t { color: color-mix(in srgb, var(--c, var(--mut)) 20%, var(--fg)); }
.t .sp { width: 9px; height: 9px; }
.mtr { height: 4px; border-radius: 9px; background: var(--fill); overflow: hidden; }
.mtr i { display: block; height: 100%; border-radius: 9px; background: var(--c); }
.pips { display: inline-flex; gap: 3px; margin-right: 7px; }
.pips i { width: 9px; height: 4px; border-radius: 9px; background: var(--fill); }
.pips .on { background: var(--ac); }
.spk { height: 18px; width: 100%; display: block; overflow: visible; }
.empty { padding: 4px 10px 6px; color: var(--mut); line-height: 1.5; }
.empty b { display: block; color: var(--fg); font-weight: 550; }
.empty b.nm { display: inline; }
.empty code { font: 500 12px var(--orca-font-mono, monospace); background: var(--fill); padding: 1px 5px; border-radius: 4px; color: var(--fg); overflow-wrap: anywhere; }

/* Controls, at Orca's sizes */
.b { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: var(--r); border: 1px solid var(--line2); font-size: 12px; font-weight: 550; white-space: nowrap; transition: background-color var(--mo), color var(--mo); }
.b:hover { background: var(--hov); }
.b.pri { background: var(--orca-primary); color: var(--orca-primary-foreground); border-color: transparent; }
.b.pri:hover { opacity: .9; }
.b.q { border-color: transparent; color: var(--mut); }
.b.q:hover { color: var(--fg); }
.b.dng { border-color: transparent; color: var(--bad); }
button:disabled { opacity: .5; cursor: default; }
.ib { width: 28px; height: 28px; display: grid; place-items: center; border-radius: var(--r); color: var(--mut); flex: none; }
.ib:hover, .ib[aria-expanded=true] { background: var(--hov); color: var(--fg); }
.pk { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 2px; padding: 2px; border-radius: var(--r); background: var(--fill); }
.pk button { height: 26px; padding: 0 8px; border-radius: calc(var(--r) - 2px); text-align: center; font-size: 12px; font-weight: 550; color: var(--mut2); white-space: nowrap; }
.pk button:hover { color: var(--fg); }
.pk button:is([aria-pressed=true], [aria-selected=true]) { background: var(--bg); color: var(--fg); box-shadow: 0 0 0 1px var(--line2); }
.pk button, .ib, .chip, .fin, .op, .pg { transition: background-color var(--mo), color var(--mo), box-shadow var(--mo), border-color var(--mo); }

/* Needs you: a band on its own ground */
.need { background: var(--body); border-bottom: 1px solid var(--line); }
.need h2 { display: flex; gap: 8px; align-items: center; height: 34px; margin: 0; padding: 0 var(--px); font-size: 12px; font-weight: 620; background: var(--head); border-bottom: 1px solid var(--line); }
.need h2 .n { border-color: var(--warni); color: var(--warn); }
.nr { display: grid; grid-template-columns: 15px minmax(0, 1fr) auto; gap: 9px; align-items: center; padding: 8px 10px 8px var(--px); }
.nr > svg { color: var(--c); }
.nr b { display: block; font-weight: 550; line-height: 1.35; overflow-wrap: anywhere; }
.nr small { display: block; font-size: 12px; color: var(--mut); overflow-wrap: anywhere; }
.nr + .nr, .need .fin, .rev .nr:first-child { border-top: 1px solid var(--line); }
/* The rows it unfolds show above the button. */
.need .tp.rq { align-items: start; padding: 8px var(--px); }
.tp.rq > svg:first-child { color: var(--warni); }
.tp.rq > .sp { margin-top: 3px; color: var(--mut); }
.tp.rq b { display: block; overflow-wrap: anywhere; }
.tp.rq small { display: block; font-size: 12px; color: var(--mut); overflow-wrap: anywhere; }
.tp.rq em { margin: 0; color: var(--warn); font-weight: 550; }
.tp.rq[aria-expanded=true] { background: var(--head); }
.tp.rq ~ :is(.tp.rq, .nr) { border-top: 1px solid var(--line); }
.det.rqd { padding: 10px var(--px) 12px calc(var(--px) + 24px); border-top: 1px solid var(--line); }
.rql { margin-bottom: 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); overflow: hidden; }
.rql .row { border-radius: 0; }
.rql .row:hover { background: var(--hov); }
.rql .row + .row { border-top: 1px solid var(--line); }
.rqa { display: flex; gap: 6px; }
.rqd .sent { margin: 0 0 10px; }
.rqd .rpl { margin-top: 0; }
.rev { display: flex; flex-direction: column-reverse; }
.need .fin { height: 32px; padding: 0 var(--px); border-radius: 0; }

/* Tabs: one subject on screen at a time */
#tabs { display: contents; }
.ptabs { position: sticky; top: 0; z-index: 5; display: grid; grid-auto-flow: column; grid-auto-columns: auto; padding: 0 4px; background: var(--bg); border-bottom: 1px solid var(--line2); }
.ptabs button { position: relative; display: flex; align-items: center; justify-content: center; gap: 7px; height: 40px; padding: 0 6px; font-size: 13px; font-weight: 550; color: var(--mut); white-space: nowrap; transition: color var(--mo); }
.ptabs button::after { content: ""; position: absolute; inset: auto 0 -1px; height: 2px; background: var(--fg); opacity: 0; transition: opacity var(--mo); }
.ptabs button:is(:hover, [aria-selected=true]) { color: var(--fg); }
.ptabs button[aria-selected=true]::after { opacity: 1; }
.in { padding: 12px; }

/* Groups, their rows and what a row unfolds */
.g { margin-top: 12px; border: 1px solid var(--line2); border-radius: var(--rl); overflow: clip; box-shadow: var(--card); }
.gh { display: flex; align-items: center; gap: 8px; width: 100%; height: 34px; padding: 0 var(--px); font-size: 12px; background: var(--head); transition: background-color var(--mo), color var(--mo); }
.gh[aria-expanded=true] { border-bottom: 1px solid var(--line2); }
.gh b { font-weight: 600; }
.gh b span { color: color-mix(in srgb, var(--bad) 88%, var(--fg)) !important; }
.gh:focus-visible { outline-offset: -2px; border-radius: 0; }
.sum { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--mut); white-space: nowrap; }
.row { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 32px; padding: 5px 10px; border-radius: var(--r); transition: background-color var(--mo), color var(--mo); }
button.row:hover { background: var(--hov); }
.row > svg:first-child { color: var(--mut); }
.row > .sp:first-child { margin: 0 1.5px; }
.row .spk { width: 64px; flex: none; }
.v { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; color: var(--mut); font-size: 12px; white-space: nowrap; flex: none; }
.v b { color: var(--fg); font-weight: 600; font-size: 13px; }
.fin { display: flex; align-items: center; gap: 7px; width: 100%; white-space: nowrap; padding: 5px 10px; font-size: 12px; font-weight: 550; color: var(--mut); border-radius: var(--r); }
.fin:hover { color: var(--fg); }
.gb > *, .gb :is(.tp, .row, .tsk, .pr, .fin) { border-radius: 0; }
.gb :is(.tp, .row, .tsk, .pr, .fin) { padding-left: var(--px); padding-right: var(--px); }
.gb :is(.tp, .tsk) { padding-top: 9px; padding-bottom: 9px; }
.gb .row { min-height: 36px; }
.gb .fin { height: 34px; }
.gb > * + :is(.tp, .row, .tsk, .fin), .more > * + :not(.akw) { border-top: 1px solid var(--line); }
:is(.tp, .gb .row, .gb > .fin, .gb .pr, .pick)[aria-expanded=true] { --mut: var(--mut2); background: var(--head); }
/* What a line such as "3 more" unfolds: rows, on the ground of a detail. */
.more { border-top: 1px solid var(--line2); background: var(--body); }
.det { padding: 2px 10px 10px 34px; font-size: 12px; }
.gb .det { padding: 12px 14px; border-top: 1px solid var(--line2); background: var(--body); }
.det p { margin: 0 0 8px; line-height: 1.5; }
.det p:last-child { margin: 0; }
.det .kv { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
.det > .kv:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.gb .det .fin { height: auto; padding: 8px 0 4px; border: 0; }
.det .fin + .st { margin-top: 4px; padding: 6px 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); }
.kv { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 2px 0; color: var(--mut); }
.kv b { color: var(--fg); font-weight: 600; }
.fa { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 20px; }
.fa div { display: flex; justify-content: space-between; gap: 8px; color: var(--mut); white-space: nowrap; }
.fa b { color: var(--fg); font-weight: 600; }
.st { margin: 0; padding: 0; list-style: none; }
.st li { display: flex; gap: 8px; padding: 2px 0; line-height: 1.45; overflow-wrap: anywhere; }
.st :is(svg, .sp) { margin-top: 2px; }
.st .num { width: 14px; color: var(--mut); flex: none; text-align: center; }

/* Session: which one, and the menu that changes it */
.sel { margin-bottom: 12px; }
.selc { position: relative; padding: 3px; border: 1px solid var(--line2); border-radius: var(--rl); background: var(--bg); }
.selc.o { z-index: 4; background: var(--pop); border-bottom-color: transparent; border-radius: var(--rl) var(--rl) 0 0; }
/* The menu goes on from the row of the session shown, over what is under it: that row keeps its place whatever its height. */
.selc [role=listbox] { position: absolute; top: 100%; left: -1px; right: -1px; padding: 0 3px 3px; border: 1px solid var(--line2); border-top: 0; border-radius: 0 0 var(--rl) var(--rl); background: var(--pop); box-shadow: 0 14px 28px -10px rgb(0 0 0 / .45); max-height: 60vh; overflow-y: auto; scrollbar-width: thin; }
.selc [role=listbox]::before { content: ""; display: block; border-top: 1px solid var(--line); margin: 2px 6px; }
.ag { display: grid; grid-template-columns: 15px minmax(0, 1fr) auto 14px; gap: 0 9px; align-items: center; width: 100%; min-height: 48px; padding: 5px 7px; border-radius: var(--r); transition: background-color var(--mo); }
button.ag:hover { background: var(--hov); }
.ag :is(.dot, .sp) { justify-self: center; }
.ag .sp { color: var(--c); }
.ag b { display: block; font-weight: 600; }
.ag small { display: block; font-size: 12px; color: var(--mut); }
.ag .bg { display: flex; align-items: center; gap: 5px; }
/* What waits there, under the whole row: it wraps between two kinds, never inside one. */
.ag .wl { grid-column: 2 / -1; font-size: 12px; font-weight: 550; color: var(--warn); }
.ag .wl > span { white-space: nowrap; }
.ag .wl .bad { color: var(--bad); }
.ag .pj { color: var(--fg); font-weight: 550; }
.ag .r { text-align: right; font-size: 12px; color: var(--mut); }
.ag .r em { display: block; max-width: 96px; font-style: normal; color: var(--c); font-weight: 550; }
/* Claude Code is gone: its data stays, in the colour of secondary text. */
.ended { --fg: var(--mut2); color: var(--fg); }

/* Session: its work, its model and its context, as one card */
.eng { border: 1px solid var(--line2); border-radius: var(--rl); overflow: hidden; }
.eng > * + * { border-top: 1px solid var(--line); }
.eng > :is(button, .md, .cx) { display: flex; align-items: center; gap: 7px; width: 100%; padding: 0 var(--px); white-space: nowrap; transition: background-color var(--mo), color var(--mo); }
.eng > button:hover { background: var(--hov); }
.eng > button:focus-visible { outline-offset: -2px; }
.eng > button[aria-expanded=true] { --mut: var(--mut2); background: var(--head); }
.eng .cv { margin-left: auto; }
.eng > .wo { gap: 9px; min-height: 50px; padding-top: 7px; padding-bottom: 7px; }
.wo > svg { color: var(--mut); }
.wo:hover > svg:last-child { color: var(--fg); }
.wo > span:first-of-type { flex: 1 1 0; }
.wo b { display: block; font-weight: 550; }
.wo small { display: block; font-size: 12px; color: var(--mut); }
.eps { padding: 4px 6px; background: var(--body); }
.eps .op { display: grid; grid-template-columns: 15px minmax(0, 1fr) auto; }
.eps .op > * { margin: 0 !important; }
.eps .op > .e { justify-self: end; }
.eps .op:hover { --mut: var(--mut2); }
.md { height: 38px; }
.md b { font-weight: 620; }
.eng > .cx { flex-direction: column; align-items: stretch; gap: 7px; padding: 8px var(--px) 11px; }
.cxh { display: flex; align-items: center; gap: 9px; }
.cxh b { font-weight: 620; }
.eng .cxh .cv { margin-left: 0; }
.stk { display: flex; gap: 1px; height: 10px; border-radius: 9px; overflow: hidden; background: var(--fill); }
.stk i { background: var(--c); min-width: 2px; flex: none; }
.box { --mut: var(--mut2); padding: 12px var(--px); font-size: 12px; background: var(--body); }
.box p { margin: 0 0 8px; line-height: 1.5; }
.box h4 { margin: 12px 0 4px; font-size: 12px; font-weight: 550; color: var(--mut); }
.acts2 { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.box .wai { display: flex; align-items: center; gap: 7px; margin: 8px 0 0; }
.held { padding: 9px 10px; margin: 2px 0 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); }
.held b { display: flex; align-items: center; gap: 6px; font-weight: 600; }
.held > b svg { color: var(--warni); }
.held .kv { padding: 0; }
.thr { position: relative; height: 5px; margin: 8px 0 5px; border-radius: 9px; background: var(--fill); }
.thr i { position: absolute; inset: 0 auto 0 0; border-radius: 9px; background: var(--warni); }
.thr u { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--fg); }
.pick { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto 14px; gap: 8px; align-items: center; width: calc(100% + 12px); margin: 0 -6px; padding: 5px 6px; border-radius: var(--rs); transition: background-color var(--mo); }
.days .pick { grid-template-columns: 82px minmax(0, 1fr) auto 14px; }
.pick:hover { background: var(--hov); }
.pick time { color: var(--mut); }
.box .pd { margin: 2px 0 8px; padding: 9px 11px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); }
.pd p:last-of-type { margin-bottom: 4px; }
/* A compaction: its sizes, and under them both on the scale of the window. */
.szs { display: inline-flex; gap: 5px; }
.szs b { font-weight: 600; color: var(--fg); }
.cpn { row-gap: 5px; padding-bottom: 7px; }
.cbr { position: relative; grid-column: 1 / -1; height: 5px; border-radius: 9px; background: var(--fill); overflow: hidden; }
.cbr :is(i, u) { position: absolute; inset: 0 auto 0 0; border-radius: 9px; background: var(--s1); }
.cbr i { opacity: .32; }
.stw { position: relative; }
.stw u { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 2px; background: var(--mut2); }
.cap { font-size: 12px; font-weight: 400; color: var(--mut); }
.box > h4:first-child { margin-top: 0; }
.cpd h4 { margin: 10px 0 3px; }
.cpd p { margin: 0 0 4px; }
.cpd .nt { white-space: pre-line; overflow-wrap: anywhere; user-select: text; }
.cpd .nt.cut { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden; }
.cpd .mre { height: 24px; color: var(--mut); }
.cpd .mre:hover { color: var(--fg); }
.cpd .fl { width: calc(100% + 8px); margin: 0 -4px; padding: 0 4px; border-radius: var(--rs); }
.lg { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto 52px; gap: 6px 9px; align-items: center; }
.lg i { width: 8px; height: 8px; border-radius: 3px; background: var(--c); }
.lg b { font-weight: 600; text-align: right; }
.lg span:nth-child(4n) { text-align: right; color: var(--mut); }

/* Session: topics, what they ask and what they wait on */
.tp { display: grid; grid-template-columns: 15px minmax(0, 1fr) 14px; gap: 9px; width: 100%; transition: background-color var(--mo), color var(--mo); }
.tp:hover { background: var(--hov); }
.tp > svg { color: var(--mut); margin-top: 2px; }
.tp:has(.awaiting) > svg { color: var(--warni); }
.tp > .cv { margin-top: 3px; align-self: start; }
.tp .l1 { display: flex; align-items: baseline; gap: 8px; }
.tp b { flex: 1; font-weight: 550; line-height: 1.4; }
.tp em { flex: none; margin-left: auto; font-style: normal; font-size: 12px; color: var(--mut); white-space: nowrap; }
.tp em.awaiting { color: var(--warn); font-weight: 550; }
.ask { margin-bottom: 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); overflow: hidden; transition: border-color var(--mo); }
.ask:has(textarea:focus) { border-color: var(--foc); }
.ask .q { padding: 8px 10px; overflow-wrap: anywhere; }
.ask .q + .q { border-top: 1px solid var(--line); }
.ask .q small { display: block; font-size: 12px; color: var(--mut); }
.ask .q b { display: block; font-weight: 550; }
.rbt { display: inline-flex; align-items: center; gap: 6px; height: 28px; margin-top: 10px; padding: 0 10px; border: 1px solid var(--line2); border-radius: var(--r); font-size: 12px; font-weight: 550; transition: background-color var(--mo); }
.rbt:hover { background: var(--hov); }
.rpl { display: flex; align-items: flex-end; gap: 4px; margin-top: 10px; padding: 3px 3px 3px 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); transition: border-color var(--mo); }
.rpl:focus-within { border-color: var(--foc); }
.rpl textarea { flex: 1; resize: none; field-sizing: content; max-height: 96px; padding: 4px 0; border: 0; background: none; line-height: 20px; outline: 0; }
.rpl .ib svg { transform: rotate(-90deg); }
.sent { display: flex; gap: 8px; margin-top: 10px; color: var(--mut); overflow-wrap: anywhere; white-space: pre-line; }
.sent svg { margin-top: 3px; color: var(--good); }
.sent b { display: block; font-weight: 550; color: var(--fg); }
.sent > .sp { margin-top: 4px; }
.sent.bad svg { color: var(--bad); }
.sent q { display: block; margin-top: 4px; color: var(--fg); user-select: text; }
.ask :is(.rbt, .rpl) { width: 100%; margin: 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; }
.ask .rbt { height: 34px; }
.ask .rbt:focus-visible { outline-offset: -2px; }
.ask .sent { margin: 0; padding: 8px 10px; border-top: 1px solid var(--line); }
.ask .aq { display: grid; grid-template-columns: minmax(0, 1fr) 28px; column-gap: 4px; padding: 8px 5px 8px 10px; }
.ask .aq + .aq { border-top: 1px solid var(--line); }
.aq > * { grid-column: 1 / -1; }
.aq > .tx { grid-column: 1; overflow-wrap: anywhere; }
.aq > .ib { grid-column: 2; grid-row: 1; align-self: start; }
.aq small { display: block; font-size: 12px; color: var(--mut); }
.aq .tx b { display: block; font-weight: 550; }
.aq.has .tx b { font-weight: 450; color: var(--mut); }
.ask .aq .sent { margin: 4px 0 0; padding: 0; border: 0; color: var(--fg); }
.aq .sent.rdy svg { color: var(--ac); }
.ask .aq .rpl { width: auto; margin: 8px 5px 2px 0; border: 1px solid var(--line2); border-radius: var(--r); }
.ask .aq .rpl:focus-within { border-color: var(--foc); }
.ask:has(.aq textarea:focus) { border-color: var(--line2); }
.rpl .ib.ok svg { transform: none; }
.ft2 { display: flex; align-items: center; gap: 6px; padding: 7px 10px; border-top: 1px solid var(--line); }
.ask .ft2 .b.q { margin-left: auto; padding: 0 4px; }
.ask .ft2 .b.q:only-child { margin-left: 0; padding: 0; color: var(--fg); }
.wt { display: grid; grid-template-columns: 14px minmax(0, 1fr) 13px; gap: 9px; width: 100%; margin-bottom: 10px; padding: 8px 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); overflow-wrap: anywhere; }
div.wt { grid-template-columns: 14px minmax(0, 1fr); }
.wt > svg { margin-top: 2px; color: var(--c, var(--mut)); }
.wt > .sp { margin-top: 3px; color: var(--c); }
.wt > svg:last-child:not(:first-child) { color: var(--mut); }
.wt small { display: block; font-size: 12px; color: var(--mut); }
.wt b { display: block; font-weight: 550; }
.wt .sg { display: flex; gap: 2px; margin: 6px 0 4px; }
.wt .sg i { flex: 1; height: 4px; border-radius: 4px; }
.wt .sa { display: flex; justify-content: space-between; gap: 8px; margin-top: 4px; }
.wt .sa > span:last-child { flex: none; }
button.wt { transition: background-color var(--mo); }
button.wt:hover { background: var(--hov); }

/* Session: its pull requests */
.plus { color: var(--good); }
.minus { color: var(--bad); }
.lc { display: inline-flex; gap: 6px; font-weight: 600; white-space: nowrap; }
.gb .none { padding: 10px var(--px); color: var(--mut); font-size: 12px; }
.tp.prw { grid-template-columns: 15px minmax(0, 1fr) auto 14px; align-items: start; }
.tp.prw > svg:first-child { color: var(--c); }
.tp.prw > .t { --c: inherit; margin-top: 1px; }
.prw b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.prw small { display: block; font-size: 12px; color: var(--mut); overflow-wrap: anywhere; }
.pvw p.ds2 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; overflow-wrap: anywhere; }
.pvw p.ds2:not(.mu) { color: var(--fg); }
.pvw .fac { display: flex; flex-wrap: wrap; gap: 2px 12px; margin-bottom: 10px; color: var(--mut); }
.bts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.bts .ib { border: 1px solid var(--line2); }
.cks { border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); overflow: hidden; }
.jb { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 10px; font-size: 12px; }
:is(.jb, .jl) + .jb { border-top: 1px solid var(--line); }
.jb .tm { margin-left: auto; flex: none; color: var(--mut); }
.jb.bad .el { font-weight: 600; }
button.jb { transition: background-color var(--mo); }
button.jb:hover { background: var(--hov); --mut: var(--mut2); }
button.jb[aria-expanded=true] { background: var(--head); --mut: var(--mut2); }
.jl { --mut: var(--mut2); padding: 10px; border-top: 1px solid var(--line); background: var(--body); font-size: 12px; }
.jl > .bts:first-child { margin-top: 0; }
.jl > p { margin: 0; }
.an { display: block; width: 100%; padding: 7px 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); margin-bottom: 6px; }
.an b { display: block; font-weight: 550; overflow-wrap: anywhere; white-space: pre-line; }
.an small { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--mut); }
button.an { transition: background-color var(--mo); }
button.an:hover { background: var(--hov); }
.lgh { display: flex; gap: 8px; margin: 10px 0 4px; color: var(--mut); }
.lgh:first-child { margin-top: 0; }
.lgh > :last-child { margin-left: auto; flex: none; }
.log { margin: 0; padding: 8px 10px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); font: 11px/1.55 var(--orca-font-mono, monospace); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow-y: auto; scrollbar-width: thin; }
.log .e { color: var(--bad); }

/* Session: the work that is in no pull request */
.pl .row.lv { border-top: 1px solid var(--line); font-size: 12px; }
.pl .row.lv > span { color: var(--mut); }
.gc, .gc span { flex: none; }
.gc { margin-left: auto; display: flex; gap: 7px; font-size: 12px; font-weight: 600; }
.pl + .pl { border-top: 1px solid var(--line); }
.osm { display: block; width: 100%; padding: 8px var(--px); }
button.osm { transition: background-color var(--mo); }
button.osm:hover { background: var(--hov); }
button.osm[aria-expanded=true] { --mut: var(--mut2); background: var(--head); }
.osm :is(.l1, .l2, .st2) { display: flex; align-items: center; gap: 8px; }
.osm b { font-weight: 600; }
.osm .t { flex: none; }
.osm .l1 > svg { color: var(--mut); }
.osm .l2 { padding: 2px 0 0 22px; font-size: 12px; color: var(--mut); }
.osm .st2 { margin-left: auto; flex: none; gap: 6px; max-width: 60%; }
.unc { padding: 10px var(--px); border-top: 1px solid var(--line); background: var(--body); }
.fin { white-space: nowrap; }

/* Session: one pull request, in the place of the session */
/* As tall as what scrolls, for its top to reach the tabs before the rest is read. */
.in:has(> .vph) { padding: 0; min-height: calc(100vh - var(--foot, 0px) - 41px); }
/* The way back stays in reach on a long pull request, under the tabs. */
.in:has(> .vph) > .bk { position: sticky; top: 41px; z-index: 3; background: var(--bg); }
.in:has(> .vph) > .bk:hover { background: var(--head); }
.vph { padding: 14px var(--px); }
.vph h1 { margin: 0; font-size: 16px; line-height: 1.35; font-weight: 600; text-wrap: balance; overflow-wrap: anywhere; }
.vph .mt { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 8px; font-size: 12px; color: var(--mut); }
.vph .mt > span:not(.t) { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.vsh { display: flex; align-items: center; gap: 8px; width: 100%; height: 34px; padding: 0 var(--px); background: var(--head); --mut: var(--mut2); border-top: 1px solid var(--line2); font-size: 12px; transition: background-color var(--mo); }
.vsh b { font-weight: 600; }
.vsh .sum { margin-left: auto; display: flex; align-items: center; }
.vsh[aria-expanded=true] { border-bottom: 1px solid var(--line2); }
.vsh:focus-visible { outline-offset: -2px; border-radius: 0; }
.vsb { padding: 12px var(--px); }
.vsb > p { margin: 0; }
.vsb.unr { border-top: 1px solid var(--line2); font-size: 12px; }
.vsb.fl0 { padding: 4px 0 6px; }
.vsb:is(.ck0, .cm0) { padding: 0; }
.ck0 .cks { border: 0; border-radius: 0; }
.ck0 .jb { min-height: 36px; padding: 4px var(--px); }
.ck0 .jl { padding: 12px var(--px); }
.ck0 .log { max-height: none; white-space: pre; overflow-x: auto; }
.vsb + .end { border-top: 1px solid var(--line2); }
.vsb .fl { height: 26px; padding: 0 10px 0 var(--px); }
.fl .lc { flex: none; font-size: 11px; }
.nws { padding: 6px var(--px); font-size: 12px; color: var(--mut); }
.cmt { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto 14px; gap: 9px; align-items: center; width: 100%; min-height: 36px; padding: 5px var(--px); transition: background-color var(--mo); }
.cmt:hover { --mut: var(--mut2); background: var(--hov); }
.cmt[aria-expanded=true] { --mut: var(--mut2); background: var(--head); }
.cmt > svg { color: var(--mut); }
:is(.cmt, .cmd) + .cmt { border-top: 1px solid var(--line); }
.cmt small { font-size: 12px; color: var(--mut); white-space: nowrap; }
.cmd { --mut: var(--mut2); padding: 10px var(--px) 12px; background: var(--body); font-size: 12px; }
.cmd p { margin: 0 0 8px; }
.cmb { white-space: pre-line; overflow-wrap: anywhere; }
.dsc { line-height: 1.55; overflow-wrap: anywhere; }
.dsc h3 { margin: 14px 0 4px; font-size: 13px; font-weight: 600; }
.dsc :is(p, pre, .tbl) { margin: 0 0 8px; }
.dsc :is(ul, ol) { margin: 0 0 8px; padding-left: 18px; }
.dsc li:has(> .cb) { list-style: none; margin-left: -18px; }
.cb { display: inline-flex; margin-right: 2px; vertical-align: -2px; color: var(--mut); }
.dsc blockquote { margin: 0 0 8px; padding-left: 10px; border-left: 2px solid var(--line2); color: var(--mut); }
.dsc > h3:first-child { margin-top: 0; }
.dsc > :last-child { margin-bottom: 0; }
.dsc hr { border: 0; border-top: 1px solid var(--line2); margin: 12px 0; }
:is(.dsc, .cmd) code { font: 12px var(--orca-font-mono, monospace); background: var(--fill); padding: 1px 4px; border-radius: 4px; }
.tbl { overflow-x: auto; }
.tbl table { border-collapse: collapse; font-size: 12px; }
.tbl :is(th, td) { padding: 4px 8px; border: 1px solid var(--line2); text-align: left; }
.lk { display: inline; color: inherit; text-decoration: underline; text-underline-offset: 2px; text-decoration-color: var(--mut); overflow-wrap: anywhere; }
.lk:hover { text-decoration-color: currentColor; }

/* Session: the files of a place, as VS Code's source control lists them */
.fls { --mut: var(--mut2); padding: 4px 0 6px; background: var(--body); border-top: 1px solid var(--line); }
.fls:has(> .fgh) { padding: 0; }
.fgh + div { padding-bottom: 4px; }
.more > .fls { border-top: 0; background: none; }
.fgh { display: flex; align-items: center; gap: 5px; width: 100%; height: 36px; padding: 0 var(--px); font-size: 12px; font-weight: 650; }
.fgh:hover { background: var(--hov); }
.fgh .n { margin-left: auto; }
.fl { display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding: 0 var(--px) 0 calc(var(--px) + 12px); font-size: 12px; }
button.fl { transition: background-color var(--mo); }
button.fl:hover { background: var(--hov); }
.fl > svg { flex: none; color: var(--mut); }
.fl .fn { flex: none; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
.fl .el { flex: 1; font-size: 11px; }
.fl.gone .fn { text-decoration: line-through; }
.lt { flex: none; width: 18px; text-align: center; font-weight: 600; }

/* Tasks: a list, not cards. Everything runs from edge to edge; only the open composer keeps a frame. */
.sec[data-k=tasks] .in { padding: 0 0 12px; }
.sec[data-k=tasks] .in > .empty { padding: 10px var(--px); }
.sec[data-k=tasks] .g { margin: 0; border: 0; border-radius: 0; box-shadow: none; overflow: visible; }
.sec[data-k=tasks] .gh { height: 30px; background: var(--body); border-bottom: 1px solid var(--line); }
.sec[data-k=tasks] .g + .g .gh, .sec[data-k=tasks] .gb + * { border-top: 1px solid var(--line); }
.co { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 6px 0 12px; border-bottom: 1px solid var(--line); font-size: 12px; }
.co b { flex: none; font-weight: 600; }
.co em span { display: flex; align-items: center; gap: 7px; white-space: nowrap; }
.co em { margin-right: auto; font-style: normal; color: var(--c, var(--mut)); font-weight: 550; }
.addr { display: flex; align-items: stretch; border-bottom: 1px solid var(--line); }
.addr .cmp { flex: 1; }
.tobl { display: flex; align-items: center; gap: 7px; padding: 0 12px; border-left: 1px solid var(--line); font-size: 12px; font-weight: 500; color: var(--mut); transition: background-color var(--mo), color var(--mo); }
.tobl:hover { color: var(--fg); background: var(--hov); }
.tobl:focus-visible { outline-offset: -2px; }
.bkh { display: flex; align-items: center; gap: 8px; padding: 14px 12px 10px; font-size: 16px; font-weight: 600; }
.bkh small { margin-left: auto; font-size: 12px; font-weight: 400; color: var(--mut); }
.qa { display: flex; align-items: center; gap: 11px; height: 40px; padding: 0 13px; color: var(--mut); }
.qa input { flex: 1; height: 100%; background: none; border: 0; color: var(--fg); }
.cmp { border-radius: 0; }
.cmp :is(input, textarea) { outline: 0; }
.cmp.o { margin: 10px 12px; border: 1px solid var(--foc); border-radius: var(--rl); }
.bkh + .cmp:not(.o) { border: solid var(--line); border-width: 1px 0; }
.cmp .bd { padding: 0 10px 10px; }
.cmp textarea { display: block; width: 100%; resize: none; background: none; border: 0; padding: 0; color: var(--fg); field-sizing: content; }
.cmp .c-t { font-weight: 550; padding: 10px 0 2px; }
.cmp .c-d { padding: 0 0 10px; font-size: 12px; }
.cb-r { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { max-width: 100%; display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border-radius: var(--r); border: 1px solid var(--line2); font-size: 12px; color: var(--mut); }
.chip:is(:hover, [aria-expanded=true]) { background: var(--hov); color: var(--fg); }
.chip.on { color: var(--fg); font-weight: 550; }
.chip.on svg { color: var(--c, currentColor); }
.c-bar { display: flex; align-items: center; gap: 6px; margin-top: 10px; }
.c-bar > :first-child { margin-right: auto; }
.hint { margin-top: 10px; font-size: 12px; line-height: 1.35; color: var(--mut); }
.hint:empty { display: none; }
.tsk { position: relative; display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; gap: 10px; align-items: start; padding: 8px 12px; transition: background-color var(--mo), color var(--mo); }
.gb .tsk { padding-top: 8px; padding-bottom: 8px; }
.tsk + .tsk { border-top: 1px solid var(--line); }
.tsk:is(:hover, :focus-within, .act) { --mut: var(--mut2); background: var(--hov); }
.ck { width: 18px; height: 18px; margin-top: 1px; border-radius: 99px; border: 1.75px solid var(--p); background: color-mix(in srgb, var(--p) 10%, transparent); display: grid; place-items: center; color: transparent; transition: background-color var(--mo), color var(--mo); }
.ck:hover { color: var(--p); }
.ck.on { background: var(--p); color: var(--bg); animation: pop .3s cubic-bezier(.22, 1, .36, 1); }
.ck:focus-visible { border-radius: 99px; outline-offset: 2px; }
@keyframes pop { 40% { transform: scale(1.22); } }
.ti { line-height: 1.4; overflow-wrap: anywhere; }
.tsk.gone .ti { color: var(--mut); text-decoration: line-through; }
.ds { font-size: 12px; color: var(--mut); }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 4px; font-size: 12px; }
.due { display: inline-flex; align-items: center; gap: 4px; color: var(--c, var(--mut)); font-weight: 500; }
.when { flex: none; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; line-height: 20px; color: var(--c, var(--mut)); white-space: nowrap; }
.tto { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; font-size: 12px; color: var(--mut); border-radius: var(--rs); transition: color var(--mo); }
.tto:hover { color: var(--fg); }
.acts { position: absolute; right: 6px; top: 2px; z-index: 2; display: flex; gap: 1px; padding: 2px; border-radius: var(--r); background: var(--pop); border: 1px solid var(--line2); box-shadow: 0 6px 16px -6px rgb(0 0 0 / .45); opacity: 0; pointer-events: none; transition: opacity .15s; }
.tsk:is(:hover, :focus-within, .act) .acts { opacity: 1; pointer-events: auto; }
.acts .ib { width: 26px; height: 26px; }
.fch { display: flex; flex-wrap: wrap; gap: 5px; padding: 12px 12px 4px; }
.pg { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 12px; border: solid var(--line); border-width: 1px 0; background: var(--body); font-weight: 600; }
.pg:hover { background: var(--hov); }
:is(.pg + .tsk, .pg + .pg) { border-top: 0; }
.tsk + .pg { margin-top: -1px; }
.sct { padding: 6px 10px 2px 40px; font-size: 12px; color: var(--mut); }

/* Coach settings, over the whole panel */
.set { position: absolute; inset: 0; z-index: 6; background: var(--bg); display: flex; flex-direction: column; }
.set header { display: flex; align-items: center; gap: 6px; height: 42px; padding: 0 10px 0 6px; border-bottom: 1px solid var(--line); }
.set header h2 { margin: 0; font-size: 13px; font-weight: 620; flex: 1; }
.set .bd { flex: 1; overflow-y: auto; padding: 14px 18px; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--mut) 34%, transparent) transparent; }
.set h3 { margin: 22px 0 2px; font-size: 13px; font-weight: 620; }
.set h3:first-child { margin-top: 0; }
.set .bd > p { margin: 0 0 8px; color: var(--mut); font-size: 12px; }
.rus { border: 1px solid var(--line2); border-radius: var(--rl); overflow: clip; }
.ru { display: grid; grid-template-columns: 14px minmax(0, 1fr) 26px; column-gap: 9px; padding: 7px 6px 8px 12px; border-bottom: 1px solid var(--line); transition: background-color var(--mo); }
.ru:is(:hover, :focus-within) { --mut: var(--mut2); background: var(--body); }
.ru > svg { color: var(--mut); margin-top: 6px; }
/* The words the rule reads are marked by a copy of the text, under the field. */
.rf { position: relative; height: 26px; }
.rf :is(input, .lt) { position: absolute; inset: 0 -5px; width: calc(100% + 10px); height: 26px; padding: 0 5px; border: 0; word-spacing: 7px; font: inherit; font-weight: 500; line-height: 26px; letter-spacing: inherit; white-space: pre; overflow: hidden; }
.rf input { background: none; color: var(--fg); outline: 0; }
.rf input::placeholder { word-spacing: 0; font-weight: 400; }
.rf .lt { color: transparent; pointer-events: none; }
.rf mark { color: transparent; border-radius: 4px; padding: 3px 4px; margin: 0 -4px; background: color-mix(in srgb, var(--c) 24%, transparent); }
.ru small { grid-column: 2/-1; font-size: 12px; line-height: 18px; color: var(--mut); }
.ru small:empty { display: none; }
.ru small.er { color: var(--bad); }
.ru .ib { width: 26px; height: 26px; opacity: 0; transition: opacity var(--mo), background-color var(--mo); }
.ru:is(:hover, :focus-within) .ib { opacity: 1; }
@media (hover: none) { .ru .ib { opacity: 1; } }
.radd { display: flex; align-items: center; gap: 9px; width: 100%; height: 38px; padding: 0 12px; color: var(--mut); transition: background-color var(--mo), color var(--mo); }
.radd:hover { color: var(--fg); background: var(--hov); }
.radd:focus-visible { outline-offset: -2px; }
.set footer { display: flex; align-items: center; gap: 8px; padding: 10px 14px 10px 18px; border-top: 1px solid var(--line); font-size: 12px; color: var(--mut); }
.set footer span { flex: 1; }
.pv { display: grid; grid-template-columns: 13px minmax(0, 1fr) auto; gap: 9px; padding: 4px 0; align-items: center; }
.pv small { color: var(--mut); font-size: 12px; }

/* Machine: tiles, then a ranking with no frame */
.tls { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; border: 1px solid var(--line2); border-radius: var(--rl); overflow: hidden; background: var(--line); }
.tl { display: grid; gap: 3px; padding: 8px 10px; background: var(--bg); transition: background-color var(--mo), color var(--mo); }
.tl:hover { background: color-mix(in srgb, var(--orca-accent) 45%, var(--bg)); }
.tl[aria-expanded=true] { background: var(--head); }
.tlw { position: relative; display: grid; background: var(--bg); }
.tlw.w { grid-column: 1/-1; }
.tl:focus-visible { outline-offset: -3px; }
.t1 { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--mut); height: 22px; }
.t1 svg { color: var(--c); }
.t1 b { margin-left: auto; font-size: 17px; font-weight: 620; color: var(--vc, var(--fg)); white-space: nowrap; }
.t1 i { font-style: normal; font-weight: 450; font-size: 12px; color: var(--mut); margin-left: 2px; }
.t2 { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; height: 18px; }
.t2 small { font-size: 12px; color: var(--mut); white-space: nowrap; }
.md-d { --mut: var(--mut2); grid-column: 1/-1; background: var(--body); padding: 10px; font-size: 12px; }
.md-d .fa { margin-top: 10px; }
.why { display: flex; gap: 7px; margin: 0 0 6px; }
.why svg { margin-top: 2px; color: var(--warni); }
.brs { display: grid; gap: 7px; margin-top: 10px; }
.bar > span { display: flex; align-items: center; gap: 6px; height: 22px; color: var(--mut); margin-bottom: 2px; }
.bar b { flex: none; margin-left: auto; color: var(--fg); font-weight: 600; }
.crs { display: flex; gap: 2px; height: 26px; align-items: flex-end; margin-top: 10px; }
.crs i { flex: 1; height: 100%; border-radius: 2px; background: linear-gradient(to top, var(--c) var(--h), var(--fill) var(--h)); }
.sec[data-k=machine] .g { margin: 14px -12px 0; border: 0; border-radius: 0; box-shadow: none; }
.sec[data-k=machine] .gh { background: none; border: 0; }
.srt { padding: 8px var(--px); }
.pr { display: grid; grid-template-columns: 14px minmax(0, 1fr) 72px 56px; gap: 9px; align-items: center; width: 100%; min-height: 30px; transition: background-color var(--mo); }
.pr > svg { color: var(--mut); }
.pr > :nth-child(4) { text-align: right; font-weight: 600; white-space: nowrap; }
.prts { --mut: var(--mut2); border: solid var(--line2); border-width: 1px 0; padding: 3px 0; background: var(--body); }
.akw:last-child > .prts { border-bottom: 0; }
.pr.sub { min-height: 26px; font-size: 12px; color: var(--mut); }
.pr.sub > :nth-child(4) { font-weight: 450; }
button.pr:hover { background: var(--hov); }
.pr small { font-size: 12px; color: var(--mut); margin-left: 6px; }
.pr.mine { background: var(--sel); --mut: var(--mut2); }
.pr.mine > svg { color: var(--ac); }
.pr.mine > .el { font-weight: 650; }
.pr.mine small { font-weight: 400; }
.rk { margin: 6px var(--px) 4px; padding-top: 6px; border-top: 1px dashed var(--line2); font-size: 12px; color: var(--mut); }

/* Asking an agent: a button on each target, then the question in what floats. It takes the place of the small meter, never of a figure. */
.akw { position: relative; }
.akb { position: absolute; z-index: 1; display: grid; place-items: center; width: 26px; height: 24px; border-radius: var(--rs); border: 1px solid var(--line2); background: var(--pop); color: var(--mut2); opacity: 0; transition: opacity .15s, background-color var(--mo), color var(--mo); }
.akb:is(:hover, [aria-expanded=true]) { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, var(--pop)); }
.akb.in-tl { right: 8px; bottom: 5px; }
.akb.in-pr { top: 3px; right: calc(56px + 9px + var(--px) + 2px); }
.pr.sub > .akb.in-pr { top: 1px; }
.akb.in-bar { position: static; height: 22px; }
:is(.akb, .akm):is(.working, .answered) { color: var(--good); }
:is(.akb, .akm).blocked { color: var(--warni); }
:is(.tlw, .bar):is(:hover, :focus-within) .akb, .akw:has(> .pr:is(:hover, :focus-visible)) > .akb, .pr.sub:hover > .akb, .akb:is(:hover, :focus-visible, .on, [aria-expanded=true]) { opacity: 1; }
.akw:is(:has(> .pr:is(:hover, :focus-visible)), :has(> .akb:is(:hover, :focus-visible, .on, [aria-expanded=true]))) > .pr > .mtr { visibility: hidden; }
@media (hover: none) { .akb { opacity: 1; } .akw > .pr > .mtr { visibility: hidden; } }
.pop:has(> .akh) { width: 296px; }
.akh { display: flex; align-items: center; gap: 8px; padding: 6px 8px 7px; font-size: 12px; color: var(--mut); }
.akh b { color: var(--fg); font-size: 13px; font-weight: 600; }
.akh span { flex: none; margin-left: auto; }
.op > .akm { flex: none; display: flex; }
.op > .akl { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow-wrap: anywhere; }
.akq { margin: 2px 4px 8px; padding: 6px 9px; border: 1px solid var(--line2); border-radius: var(--r); background: var(--bg); transition: border-color var(--mo); }
.akq:focus-within { border-color: var(--foc); }
.akq textarea { display: block; width: 100%; max-height: 120px; padding: 0; border: 0; resize: none; field-sizing: content; background: none; line-height: 20px; outline: 0; }
.akf { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px 4px; }
.akf .b { flex: none; }

/* Large charts: lines in a stretched drawing, words around it */
.cht { position: relative; height: 104px; padding: 5px 4px 18px 28px; font-size: 11px; line-height: 14px; color: var(--mut); }
.cht svg { display: block; width: 100%; height: 100%; overflow: visible; }
.cht > span { position: absolute; white-space: nowrap; }
.cht > .y { right: calc(100% - 22px); transform: translateY(-50%); }
.cht > :is(.x0, .x1, .xm) { bottom: 0; }
.cht > .x0 { left: 28px; }
.cht > .x1 { right: 4px; }
.cht > .xm { left: 28px; right: 4px; text-align: center; }
#cursor { position: absolute; z-index: 2; width: 1px; background: var(--mut); pointer-events: none; }
#cursor i { position: absolute; left: -3.5px; width: 8px; height: 8px; margin-top: -4px; border-radius: 9px; background: var(--c); box-shadow: 0 0 0 1.5px var(--bg); }

/* Weekly reads: a dot for unread, the whole row opens the article */
.sec[data-k=reads] .in { padding: 0 0 14px; }
.wks { border-bottom: 1px solid var(--line); }
.wkr { display: grid; grid-template-columns: 7px minmax(0, 1fr) auto 14px; gap: 10px; align-items: start; width: 100%; padding: 11px 12px; transition: background-color var(--mo); }
.wkr:hover { --mut: var(--mut2); background: var(--hov); }
.wkr + .wkr { border-top: 1px solid var(--line); }
.wkr > i { width: 7px; height: 7px; border-radius: 9px; background: var(--ac); margin-top: 25px; }
.wkr small { display: block; font-size: 12px; line-height: 18px; color: var(--mut); }
.wkr b { display: block; font-weight: 600; line-height: 20px; text-wrap: pretty; overflow-wrap: anywhere; }
.wkr em { font-style: normal; font-size: 12px; line-height: 18px; }
.wkr > svg { color: var(--mut); margin-top: 2px; }
:is(.wkr, .art).rd > i { background: none; }
.wkr.rd b { font-weight: 400; }
.wkr.rd :is(b, em) { color: var(--mut); }
.bk { display: flex; align-items: center; gap: 6px; width: 100%; height: 36px; padding: 0 12px; font-size: 12px; color: var(--mut); border-bottom: 1px solid var(--line); transition: color var(--mo), background-color var(--mo); }
.bk:hover { color: var(--fg); background: var(--hov); }
.bk svg { transform: rotate(180deg); }
.wh { padding: 14px 12px 6px; }
.wh > div { display: flex; gap: 8px; align-items: center; font-size: 12px; height: 24px; }
.wh p { margin: 6px 0 0; font-size: 16px; line-height: 1.35; font-weight: 600; letter-spacing: -.01em; text-wrap: balance; overflow-wrap: anywhere; }
.sec[data-k=reads] h4 { margin: 16px 12px 4px; font-size: 12px; font-weight: 600; color: var(--mut); }
.art { display: grid; grid-template-columns: 7px minmax(0, 1fr) 14px; gap: 10px; align-items: start; width: 100%; padding: 7px 12px; transition: background-color var(--mo); }
.art:hover { --mut: var(--mut2); background: var(--hov); }
.art > i { width: 7px; height: 7px; border-radius: 9px; background: var(--ac); margin-top: 6px; }
.art b { display: block; font-weight: 550; line-height: 1.45; overflow-wrap: anywhere; }
.art small { display: block; font-size: 12px; color: var(--mut); }
.art > svg { color: var(--mut); margin-top: 3px; opacity: 0; transition: opacity var(--mo); }
.art:is(:hover, :focus-visible, .rd) > svg { opacity: 1; }
.art.rd b { font-weight: 400; color: var(--mut); }
.rp { display: flex; align-items: center; gap: 7px; margin: 12px 12px 0; height: 28px; font-size: 12px; color: var(--mut); transition: color var(--mo); }
.rp:hover { color: var(--fg); }

/* Quotas, pinned at the bottom */
.ft { flex: none; max-height: 60%; overflow-y: auto; scrollbar-width: thin; border-top: 1px solid var(--line); background: var(--bg); padding: 4px 4px 6px; }
.ft > .empty { padding-top: 10px; }
.qs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; width: 100%; padding: 6px 8px; border-radius: var(--r); transition: background-color var(--mo); }
.qs:hover { background: var(--hov); }
.qh { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--mut); height: 20px; white-space: nowrap; }
.qh .spk { flex: 1; height: 14px; }
.qh b { margin-left: auto; font-size: 14px; font-weight: 640; color: var(--fg); }
.qb { display: block; position: relative; height: 5px; border-radius: 9px; background: var(--fill); margin: 5px 0; }
.qb i { position: absolute; inset: 0 auto 0 0; border-radius: 9px; background: var(--c); }
.qb u { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--fg); border-radius: 2px; box-shadow: 0 0 0 1.5px var(--bg); }
.qs small { font-size: 12px; color: var(--mut); display: block; }
.qs .old { grid-column: 1/-1; }
.qd { --mut: var(--mut2); margin: 6px 8px; padding: 4px 12px 10px; font-size: 12px; border: 1px solid var(--line2); border-radius: var(--rl); background: var(--body); }
.qd .h3 { display: flex; justify-content: space-between; gap: 7px; margin: 8px 0 4px; font-weight: 550; }
.qd .cht { height: 84px; }
.qd p { margin: 8px 0 0; color: var(--mut); }

/* What floats */
.pop { position: absolute; z-index: 9; width: 264px; max-width: calc(100% - 16px); max-height: calc(100% - 16px); overflow-y: auto; scrollbar-width: thin; padding: 4px; border-radius: var(--rl); background: var(--pop); color: var(--orca-popover-foreground); border: 1px solid var(--line2); box-shadow: 0 16px 36px -12px rgb(0 0 0 / .5); animation: in .16s cubic-bezier(.22, 1, .36, 1); }
.pop:focus { outline: 0; }
@keyframes in { from { opacity: 0; translate: 0 -4px; } }
.pop h5 { margin: 0; padding: 6px 8px 4px; font-size: 12px; font-weight: 550; color: var(--mut); }
.pop hr { border: 0; border-top: 1px solid var(--line); margin: 4px; }
.op { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 30px; padding: 4px 8px; border-radius: var(--rs); }
.op:is(:hover, [aria-checked=true], [aria-current=true], [aria-selected=true]) { background: var(--hov); }
.op > svg { color: var(--c, var(--mut)); }
.op > span { flex: 1; }
.op > .dot { width: 8px; height: 8px; }
.op small { display: block; font-size: 12px; color: var(--mut); }
.op .e { flex: none; margin-left: auto; font-size: 12px; color: var(--mut); }
.op[role=option] > .e { flex: 0 1 auto; text-align: right; }
.op[role=option] { cursor: pointer; }
.op.in2 { padding-left: 26px; }
.ac { overflow-y: auto; scrollbar-width: thin; }
.srch { position: sticky; top: -4px; z-index: 1; background: var(--pop); display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px; color: var(--mut); border-bottom: 1px solid var(--line); margin-bottom: 4px; }
.srch input { flex: 1; background: none; border: 0; outline: 0; }
.cal { padding: 2px 4px 6px; }
.cal header { display: flex; align-items: center; font-weight: 600; padding: 0 0 2px 6px; }
.cal header span { flex: 1; }
.cal > div { display: grid; grid-template-columns: repeat(7, 1fr); text-align: center; font-size: 12px; }
.cal > div > span { color: var(--mut); padding: 3px 0; }
.cal > div button { height: 28px; text-align: center; border-radius: var(--rs); }
.cal > div button:hover { background: var(--hov); }
.cal button:disabled { color: var(--mut); opacity: .45; background: none; }
.cal .td { font-weight: 700; color: color-mix(in srgb, var(--ac) 50%, var(--fg)); }
.cal [aria-pressed=true] { background: var(--orca-primary) !important; color: var(--orca-primary-foreground); }
.hr { display: flex; align-items: center; gap: 8px; padding: 4px 8px 6px; font-size: 12px; color: var(--mut); }
.hr input { height: 28px; width: 92px; margin-left: auto; padding: 0 8px; border-radius: var(--rs); border: 1px solid var(--line2); background: none; }
.hr.wide input { flex: 1; min-width: 0; }
.tip { position: absolute; z-index: 11; width: max-content; max-width: min(260px, calc(100% - 16px)); padding: 5px 8px; border-radius: var(--rs); background: var(--fg); color: var(--bg); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; pointer-events: none; }
.toast { position: absolute; left: 50%; bottom: calc(var(--foot, 80px) + 14px); translate: -50%; z-index: 10; display: flex; align-items: center; gap: 8px; width: max-content; max-width: calc(100% - 24px); min-height: 36px; padding: 6px 12px; border-radius: var(--rl); background: var(--pop); color: var(--orca-popover-foreground); border: 1px solid var(--line2); box-shadow: 0 12px 28px -10px rgb(0 0 0 / .5); }
.toast > svg { color: var(--c); }
.toast > span { white-space: pre-line; overflow-wrap: anywhere; }
.toast .b { margin-right: -6px; }
.hl { animation: hl 1.8s cubic-bezier(.22, 1, .36, 1); }
@keyframes hl { 0%, 55% { box-shadow: inset 0 0 0 2px var(--foc); background-color: var(--sel); } }
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
  .hl { outline: 2px solid var(--foc); }
}
`
