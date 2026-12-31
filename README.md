# orca-cockpit

A panel beside your agents in [Orca](https://github.com/stablyai/orca): which session needs you, what each one is doing, your tasks, your machine and your Claude quotas.

It comes as two parts that work together:

- an **Orca plugin**, the panel and the worker that collects its data,
- a **Claude Code plugin**, the companion, through which each session sends what it knows.

> [!IMPORTANT]
> Orca is required. Outside it, nothing is drawn.

## What you see

| Part | Content |
|---|---|
| **Needs you** | Requests for approval, with their links and answers, questions, failed checks, topics awaiting an answer (one leaves once you have answered all its questions or replied to it, until the agent updates it), tasks that block or are late. A status bar item counts them when the panel is closed. |
| **Session** | Every session, with what waits for you in each (questions, approvals, failed checks, topics), those that need you first. Then the session in front: its issue or epic, model, context and its compactions (when, who asked, the size before and after, what the summary was told to keep), topics (with an answer to each question, sent together, and a reply to the whole topic), subagents, cost and prompt cache. Its pull requests come first, each with a view of its own: why a check failed, description, files and commits. Then its local changes: the folders with work in no pull request, and the temporary files. |
| **Tasks** | Your Todoist tasks of the day, what comes next and the backlog. Add one in a line, make it repeat, send one to an agent, set what the coach blocks on. |
| **Machine** | CPU, memory, GPU, network and disk, and which programs use them. Ask an agent about any of them, such as why the swap is full. |
| **Reads** | Weekly reading reports from your claude.ai artifacts. |
| **Quotas** | The 5-hour and weekly windows, always at the bottom. |

The panel takes the colours of your Orca theme.

## Requirements

- Orca 1.4.321 or later, on Linux or Windows.
- Claude Code with mods support.
- For pull requests and checks, the CLI of the forge your repositories are on, signed in:
  - GitHub: [GitHub CLI](https://cli.github.com), with `gh auth login`.
  - Azure DevOps: [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), with `az login`. Its `azure-devops` extension is not needed. The panel asks it for a token, keeps the token in memory, and reads Azure DevOps's REST API with it. An `az devops login` or a personal access token is not used.

  A repository elsewhere shows its branch and changes only, and says that its remote is on neither.
- A [Todoist API token](https://app.todoist.com/app/settings/integrations/developer) for the tasks, optional.

## Install

### 1. The Orca plugin

```bash
orca-ide plugin install https://github.com/phvn-orga/orca-cockpit --ref main
```

`--ref main` lets `orca-ide plugin update` follow new versions: without it, Orca keeps the commit installed. Orca asks you to approve what the plugin may do. On Windows the CLI is `orca`.

### 2. The Claude Code plugin

The companion reads eight mods and installs them with it, so add their marketplaces first:

```bash
for mod in approvals topics auto-model cache-keeper session-trail ci-watch coach context-guard orca-cockpit; do
  claude plugin marketplace add "https://github.com/phvn-orga/$mod.git"
done
claude plugin install orca-cockpit@orca-cockpit
```

<details>
<summary>PowerShell</summary>

```powershell
'approvals','topics','auto-model','cache-keeper','session-trail','ci-watch','coach','context-guard','orca-cockpit' | ForEach-Object {
  claude plugin marketplace add "https://github.com/phvn-orga/$_.git"
}
claude plugin install orca-cockpit@orca-cockpit
```

</details>

To update from a version older than 0.5.0, first add the `context-guard` marketplace as above, then run `claude plugin install context-guard@context-guard`: Claude Code does not load the companion while one of the mods it reads is missing.

Restart your sessions, then open the panel with the **Show the cockpit** command.

> [!NOTE]
> Inside Orca, the companion hides the `approvals`, `topics` and `auto-model` rows above the prompt, since the panel shows them. They come back if the panel stops answering.

## Configure

**Todoist.** Put your token in `~/.config/todoist/api-token`, readable by you alone, or point `TODOIST_TOKEN_FILE` to it. The panel and the [coach](https://github.com/phvn-orga/coach) mod use the same file.

**Coach rules.** The settings button of the Tasks tab edits what blocks your prompts. They are the coach's own settings: the same as in `/config`.

**Weekly reads.** Set `reports` to the beginning of the titles of your report artifacts; the rest of each title is the week. With `Weekly reading `, the artifact `Weekly reading 2026-W01` is read. Each report lists its articles in an `articles.json` file.

```bash
claude plugin configure orca-cockpit@orca-cockpit
```

## Good to know

- A pull request is the session's when the session committed on its branch or changed files git tracks there. One on the branch it only stands on shows as long as it stays there. They stay after their worktree is removed, and for 30 days after the session was last seen. When a branch served several, the open one shows, else the last.
- **Review changes** shows the workspace of the branch with Source Control open, where you read the diff and leave notes for the agent. When that workspace is gone, the files open on the forge.
- The description, commits and files of a pull request are read when you open it, and the log of a failed check when you ask for it. Azure DevOps gives no count of lines.
- On Azure DevOps, the checks are the last build of each pipeline on the pushed commit: the pull request's builds, or those the push started when it has none. The other branch policies, such as required reviewers, do not show, and a topic that waits on a pull request shows its state on GitHub only.
- A remote that goes through an SSH host alias (`git@github-work:owner/name.git`) is recognised by its real host, as `ssh -G` gives it on the machine Orca runs on: for a session under WSL, the alias must be in the SSH configuration on the Windows side too. When `ssh` is missing or fails, the panel says that the SSH host was not resolved.
- A press on a changed file opens its diff in the Orca workspace that holds it, and moves you there. A file git does not track opens as it is. A temporary file, or one no workspace holds, shows in Orca's browser, as does a request's link to a file outside its session's workspace. A Markdown one opens as a copy in Orca's editor instead, formatted, where a note on a passage reaches the session.
- That copy is in `.drafts/copy-of` at the root of the session's workspace, under the original's whole path, readable by you alone, and git ignores it. The original never changes: what you type stays in the copy. When the original changes after you edited the copy, yours is kept beside the new one as `<name>.edited.md`. When no copy can be made, the file shows in the browser.
- Orca's browser shows the file itself when it can (`.html`, `.md`, `.json`, `.pdf`, images), else a read-only text copy, made again at each press and kept under `~/.cache/orca-cockpit/view`.
- Past 1,000 untracked files, or when git takes more than 2 seconds to list them, a new folder counts as one file and does not unfold.
- The question you ask about the machine leaves with what the panel reads then: the figures, their curve over the last minutes and the process ids of a program, never its command line, which can hold a secret. The swap, a disk's space and a program have no curve of their own: the agent gets the whole memory's, the disks' reads and writes, or the machine's.
- Quotas are read from a session's answers: usage made elsewhere shows at the next one.
- A conversation whose compaction notes are very long shows its latest compactions only.
- Token totals are unknown in a conversation started before the companion was installed.
- A session sends its data to the worker on `127.0.0.1`. It first checks that the worker knows the token written in `~/.cache/orca-cockpit/api.json`, and sends nothing otherwise.

## Develop

```bash
git clone https://github.com/phvn-orga/orca-cockpit.git
cd orca-cockpit

orca-ide plugin dev load .          # the panel, reloaded as you edit
claude --plugin-dir ./plugin        # a session with the companion

orca-ide plugin test orca           # tests of the Orca side
claude plugin test plugin           # tests of the companion
node orca/tests/harness.mjs         # the panel in a browser, on sample data
```

`orca/src/api.ts` is the contract between the two parts; `plugin/hooks/api.ts` is its identical copy. The description of a pull request is read with [marked](https://github.com/markedjs/marked), vendored in `orca/vendor` under its own MIT license. [DESIGN.md](DESIGN.md) holds the interface rules and [PRODUCT.md](PRODUCT.md) the purpose.
