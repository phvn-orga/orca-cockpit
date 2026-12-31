# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers who run several Claude Code sessions at once in Orca, one per workspace. They look at the panel between two prompts, for a few seconds, to know which agent needs them and what remains to do. (Inferred from the epic, to confirm.)

## Product Purpose

A panel beside the agents that shows each session's work, the state of its pull requests and checks, the machine, the tasks of the day and the subscription's quotas. It succeeds when nobody has to walk through the terminals to know where things stand.

## Positioning

It shows what the Claude Code mods publish (topics, model choice, cache, places worked in), which no other panel has access to.

## Operating Context

An html panel in Orca's right sidebar, 340 to 520 px wide, beside a terminal. Orca shows one sidebar panel at a time, so the cockpit is a single panel, and a status bar item says what waits when it is closed. The frame has no network: every asset is vendored. Linux and Windows.

## What it holds

- **Needs you**, above everything: questions, failed checks, topics that await an answer, tasks that block or are late.
- **Session**: the session in the focused workspace or the one picked, the issue or epic of its workspace, the tasks sent to it, its model, context, pull requests, local changes, topics, subagents, cost and cache. A pull request is the session's when it committed on its branch or holds changes there, and stays after its worktree is removed. It opens in the place of the session, with why a check failed; its diff is read in Orca's Source Control, never in the panel. Local changes hold only the work that is in no pull request. The list of sessions says what waits in each, by kind, from what Needs you lists, and puts those that need the person first, the idle ones last. A session that has ended its turn reads `Needs you` while something waits there, else `Idle`, even while a server or a watch it started goes on: its row names these tasks. One that works stays `Working`, whatever waits, unless it asks a question. Failed checks show in every session on their branch, once in Needs you. A subagent that runs is work: the session stays `Working`. The context holds the history of the conversation's compactions, those before a resume included; `/context-guard` lists those of every session. A topic with a question the person has not answered reads `Awaiting you`, whatever state the agent gave it, and still says what it waits on outside. A reply to a topic goes to the session as a prompt. The topic then reads `Answered`, with the reply, and leaves Needs you until the agent has read it and updated the topic. Each question of a topic can also get its own answer: the answers are kept as they are typed, then sent together as one prompt, so that the agent does not start on the first while the person writes the next. A single question left is answered at once. The topic stays in Needs you, which says how many answers it still awaits and how many are not sent, until none is left. Answers refused come back on their questions, not sent. A question the agent takes away while its answer is not sent leaves the text in the reply to the topic. With a `topics` mod that takes whole replies only, the panel offers that one reply.
- **Tasks**: the coach's state, the tasks of the day and what comes next, a quick add. The backlog (tasks with no date) is a view of its own. A task can be sent to an agent of the workspace, to a new agent, or to a new workspace.
- **Machine**: what is used, and by what. The person asks an agent about a domain, a measure, a program or a part of one, from where they read it. It works as handing over a task: choose where it goes, and it leaves, with a question made for what was pointed at, or the person's own. It goes on this machine only, since the agent has to look at the one shown. The agent gets the figures of what was pointed at, its alerts and its curve, the rest of the machine in short and, for a program, its process ids, never a command line, which can hold a secret. It explains first: it stops no program and changes no setting unless the person asks for it there.
- **Reads**: the weekly reports, then the articles of the one opened.
- **Quotas**, always at the bottom.

## Capabilities and Constraints

- Orca is required. Without it nothing is drawn.
- The worker collects the machine, forge and task data. Each session sends its own through one stream.
- The Claude Code side needs the eight mods it declares: Claude Code does not load it when one is missing. A part with no data yet is left out, without an error.
- The coach reads the tasks itself and works without Orca. Its settings are read from and written to its own configuration. The panel keeps none.
- Quotas are read from a session's answers: usage made elsewhere shows at the next answer.

## Brand Commitments

It looks like Orca: the active theme's colours and nothing else, Orca's font, tabular figures, the Lucide icons. The rules are in `DESIGN.md`. The panel's text is in English.

## Product Principles

- What waits for the person comes first, with the action that settles it.
- A fact shows in one place.
- One line per subject, its detail unfolds in place.
- Say when a figure is old or missing, and what to do about it.

## Accessibility & Inclusion

Text at 4.5:1 or more in every theme, no state told by colour alone, every action reachable by keyboard, reduced motion respected.
