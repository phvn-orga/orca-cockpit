---
name: orca-cockpit
description: One more pane of Orca, beside the agents, in whatever theme Orca wears.
colors:
  bg: "var(--orca-card)"
  fg: "var(--orca-foreground)"
  mut: "var(--orca-muted-foreground)"
  line: "var(--orca-border)"
  pop: "var(--orca-popover) in a light theme, var(--orca-foreground) 10 % over the background in a dark one"
  primary: "var(--orca-primary)"
  primary-fg: "var(--orca-primary-foreground)"
typography:
  view-title: { fontFamily: "var(--orca-font-sans)", fontSize: "16px", fontWeight: 600, lineHeight: 1.35 }
  body: { fontFamily: "var(--orca-font-sans)", fontSize: "13px", fontWeight: 400, lineHeight: 1.45 }
  detail: { fontFamily: "var(--orca-font-sans)", fontSize: "12px", fontWeight: 400, lineHeight: 1.45 }
  mark: { fontFamily: "var(--orca-font-sans)", fontSize: "11px", fontWeight: 600 }
rounded:
  card: "var(--orca-radius)"
  control: "calc(var(--orca-radius) * .8)"
  small: "calc(var(--orca-radius) * .6)"
spacing:
  edge: "12px"
  gap: "9px"
components:
  button: { rounded: "{rounded.control}", height: "28px", padding: "0 10px" }
  button-primary: { backgroundColor: "{colors.primary}", textColor: "{colors.primary-fg}", rounded: "{rounded.control}", height: "28px" }
  chip: { rounded: "{rounded.control}", height: "26px", padding: "0 8px" }
  band: { height: "34px", padding: "0 12px", typography: "{typography.detail}" }
  menu: { backgroundColor: "{colors.pop}", rounded: "{rounded.card}", width: "264px", padding: "4px" }
---

# Design System: orca-cockpit

The reference is `design/cockpit.html`, built from `design/src/` with `node design/build.mjs`. The class names below are its own.

## Overview

The panel is one more pane of Orca. It brings no colour, no font and no control of its own, so it looks at home in any theme. Someone reads it for a few seconds between two prompts: what waits comes first, a subject takes one line, and its detail unfolds in place.

From top to bottom: `Needs you`, which leaves with the scroll; four tabs, which stay; the open view; the quotas, always at the bottom.

## Colors

Every colour derives from the variables Orca hands the frame and updates live. A new part uses these tokens, never an `--orca-*` variable or a literal.

| Token | From | For |
|---|---|---|
| `--bg` `--fg` `--mut` `--line` `--pop` | card, foreground, muted-foreground, border, popover | ground (that of Orca's own right panes), text, secondary text, hairlines, what floats. In a dark theme `--pop` is `--fg` 10 % over `--bg`: a black theme gives its popover the background's own colour |
| `--mut2` | `--mut` 45 %, the rest `--fg` | secondary text on any tinted ground |
| `--line2` | `--fg` 20 % | the edge of a card, a control, an open band |
| `--head` `--body` | `--fg` 9 % and 3 % (5 % in a dark theme) over `--bg` | an open or titled band; what it unfolds |
| `--hov` `--fill` `--sel` | accent 62 %, `--fg` 9 %, `--ac` 14 % | hover (`--fg` 5 % on what floats, where the accent can be the ground itself); the empty part of a meter; the session on screen |
| `--foc` | ring 70 %, the rest `--fg` | focus |
| `--ac` | the first of ring and primary that has a hue, else the blue Orca marks unread with | the accent: unread dots, small meters |
| `--good` `--warn` `--warni` `--bad` | Orca's own success and warning values, and destructive, each mixed with the theme | states; `--warn` for text, `--warni` for marks |
| `--s1` to `--s5` | `--ac`, turned around the hue circle at a fixed lightness | series: context, metrics, labels, projects |

**The Tint Rule.** A part on `--head`, `--body` or `--hov` sets `--mut: var(--mut2)`. Without it, secondary text falls under 4.5:1 in several themes.

**The Fold Rule.** What is open takes `--head`, and what it unfolds sits on `--body` (`.det`, `.box`, `.eps`, `.more`, `.prts`), or in a block on `--bg` when it is already inside a detail. The bands of a view, whose rows stay on `--bg`, are the exception.

**The Amber Rule.** Amber marks (an icon, a dot, a word, a meter). It is never the ground of a band, a card or a block. A tag is tinted by its own state, amber included.

**The Word Rule.** A colour never says a state alone: a word, an icon or a tooltip says it too.

## Typography

Orca's font, tabular figures. 13px for what is read first, 12px for everything around it, 11px only in tags and counts, 16px for the title of a view entered from another (Backlog, a report, a pull request). Figures of a tile are 17px, those of a quota 14px.

Weight ranks, size does not: 400 for text, 550 for the name of a row, 600 to 620 for headings and figures.

## Layout

The panel is 340 to 520px wide and has one column. Everything starts 12px from the edge (`--px`), or 12px from the edge of its card.

- **Session** is made of cards, 12px apart. It is the only view with cards. What the session produced comes first: its pull requests, then its local changes, then its topics.
- **A pull request**, entered from Session, takes its place from edge to edge, in bands.
- **Tasks** and **Reads** run from edge to edge, in bands and rows parted by hairlines.
- **Machine** has one framed grid of tiles, then a ranking without a frame.

A title a person wrote wraps in a row where it is the subject (a topic, a task) and is cut with an ellipsis where it names something else (a branch, a session, a chip). Never let it push what is at its right: that part does not shrink.

## Elevation & Depth

Flat. Hairlines and the two tints part things; a card adds a shadow that is barely there (`--card`). Only what floats over the content (menus, tooltips, toasts, the open session selector, a task's actions) has a real shadow, and it always has an edge too.

## Shapes

Radii follow Orca's: `--orca-radius` for cards and menus, `--r` for controls and blocks, `--rs` for tags and options. A row, a band and a hover fill are square: they touch both edges.

Icons are Lucide, the set Orca draws with, 13 to 15px, stroke 1.75.

## Components

- **Tabs** (`.ptabs`): 40px, a 2px line under the open one. Each shows a count or a dot, and says in its name and tooltip what the dot means. The arrows move between them. A tab's content changes without animation.
- **Band** (`.gh`): name, count in a box (`.n`), what it sums up to at the right, chevron. 34px on `--head` in Session, 30px on `--body` in Tasks. The whole band folds. The sum shows what the fold hides: leave it out when the open content already says it, except a count that waits for the person.
- **Card** (`.eng`, `.g`): a `--line2` edge around bands and rows. Never a card in a card.
- **Row** (`.row`, `.tp`, `.tsk`, `.wo`): icon, name, state or value at the right, chevron when it unfolds, `external-link` when it leaves the panel. At least 36px (30px in a ranking), a hairline above. Open, it takes `--head`, and its detail follows on `--body` in the same frame. A program of the ranking (`.pr`) opens on its parts, has no chevron, and keeps its place while it is open.
- **Session row** (`.ag`): what the agent does, the session's title, its project and workspace, the state and since when. A line more for what waits there (`.wl`), in words, amber, a failed check in `--bad`; no line when nothing does. It wraps between two kinds and is never cut. The menu opens from the row of the session shown, over the content.
- **File** (`.fl`): the one row under 30px, 24px and without a hairline, listed as source control lists it: icon, name, folder, then the letter of its change in the name's color. Staged files stand apart from the others, each group folding under its count (`.fgh`); past ten, the rest is behind "N more".
- **Pull request** (`.prw`): title on two lines at most, repository, number and state, then its checks in one tag. It unfolds to a preview (`.pvw`): three lines of description, what it holds in figures, its checks, then `Details`, `Review changes` and the forge. The merged and closed ones fold under their count.
- **View entered from another** (`.bk`, `.vph`): it opens at its top, under a back bar that sticks below the tabs and names the list it returns to. Going back finds the list where it was, the focus on the row left. The header holds what identifies the subject and its actions; the rest is in bands. In a pull request, `Checks` comes first when one failed, last otherwise.
- **Checks** (`.cks`, `.jb`): one line each, the failed ones first. Only a failed one unfolds, to why (`.jl`): each error the forge reports is a block (`.an`) that opens its file at its line. The view adds the end of the step that failed (`.log`), in the monospace font, never wrapped; the whole log opens as text. The panel draws no diff: Orca's Source Control does.
- **Local changes** (`.osm`): one row per folder with work in no pull request, its branch or path under its name. It unfolds to the files. The temporary files close the group.
- **Block** (`.ask`, `.wt`, `.held`): a bordered box on `--bg` inside a detail, for the one thing to read there: a question, what a topic waits on, a model switch held back. A question names what to decide in small text and asks in bold. `Reply` is its last row and becomes the field. Where each question takes its own answer, a button at its right opens a field under it, one at a time: a check keeps the answer and goes to the next question, an arrow sends it. A question that has an answer loses its bold; under it, a check says it is answered, a pencil in the accent that it is not sent yet. The last row then holds `Send N answers`, primary, once some are kept, and `Reply to the topic`, quiet.
- **Request** (`.tp.rq`): in `Needs you`, above everything else, whichever session asks. Closed, three short lines: the action, its target, then why it needs the person, its session and its age. Open, what a refusal means, what to read first (`.rql`, one row per link, which says where it opens), then Approve, Correct and Refuse. Every request shows; one other need stays under them, the rest folds. The panel never shows what a link holds.
- **Card editor** (`.cmp`): one card to add a task and to edit one. Title, description, chips for project, date, labels and priority, then Cancel and one primary button. Editing adds Delete at the left. The sentence is read while it is typed, and the chips show what was understood. A card that holds changes stays where it is when another opens; one where nothing was typed gives way.
- **Menu** (`.pop`, `.op`): opens under what called it, over it when there is no room, never outside the panel; a long one scrolls. The focus enters it, Escape gives it back. Options are 30px: icon, name, hint at the right.
- **Asking an agent** (`.akb`): a button on each tile, measure, program and part of a program. It shows under the pointer and on focus, over a curve or a meter, never over a figure. It opens the menu a task has, and a press on a destination sends: the target comes with its own question. An empty field at the end of the menu (`.akq`) takes another one, sent to the destination pressed, or by Enter to a new agent. Once asked, the target keeps the button as a mark, until the agent is closed: a spinner, a person in amber when the agent needs one, a check once it has answered. What was typed there and not sent is back when the target opens again.
- **Actions of a row** (`.acts`): appear over its right end on hover and on focus.
- **Tag** (`.t`) states, **chip** (`.chip`) is pressed. **Buttons**: one primary per card at most, the rest outlined (`.b`) or bare (`.b.q`, `.ib`).
- **Settings** (`.set`): cover the panel, with a back button, and take what is under them out of the tab order.

### States of a reading

The state takes the place of the value, in the same row, in words and in `--mut`. It never adds a banner and never empties the rest of the view.

- Nothing to show: say so (`None yet`). A whole view with nothing says what it lacks and how to get it (`.empty`).
- Not read yet: `Reading`, without a spinner. The spinner means that something runs.
- Old: keep the figure and add its age.
- Source missing or signed out: name it and the command that fixes it.
- Session ended: its data stays, in `--mut`.
- Asked for, not done yet: show the choice as made, with the spinner and when it applies (`Pauses after this turn`), until the session's state shows it or refuses it. Never a delay of the panel's own.
- Refused after the fact: what was typed comes back where it was typed, with the reason beside it until the person acts.

The mockup draws the first one and the age of the quotas. The others follow this rule.

### Motion

| What | How |
|---|---|
| Hover, selection, chevron | 150ms, `cubic-bezier(.4,0,.2,1)` (`--mo`) |
| Unfold, fold | 200ms and 180ms, `cubic-bezier(0,0,.2,1)`, height and opacity |
| Menu | 160ms, from 4px above |
| Running | a stepped spinner, one turn a second |

A redraw updates the page in place, so that these transitions survive it. A tab's content, a new sort and a new value do not move. With reduced motion, nothing does: the state changes at once.

## Do's and Don'ts

- **Do** start a new part from a band or a row that exists, and check it at 340px, in a light, a dark, a black and a high contrast theme.
- **Do** give every button a name that says what it acts on (`Edit: <task>`).
- **Do** keep a key on what survives a redraw (`data-f`), unique in the panel: focus and transitions depend on it.
- **Don't** write a colour, a radius or a duration that a token holds.
- **Don't** add a card outside Session.
- **Don't** show a fact in two places. A band's sum and a tab's count are summaries of what they open.
