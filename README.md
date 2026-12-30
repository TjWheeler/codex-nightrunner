# Nightrunner for Codex

Run a long task across fresh Codex threads without pasting restart prompts.
Each session works in the same directory. At a milestone, Codex writes a short
handover. Nightrunner starts a fresh thread with the original task and that note.

This is a port of [claude-nightrunner](https://github.com/TjWheeler/claude-nightrunner).
The plugin exposes six MCP tools and includes a skill for choosing them. A local process drives
[Codex App Server](https://developers.openai.com/codex/app-server) over stdio.
The conversation that launches it stays separate from the worker threads.

## Install

### Portable package

A portable build includes Node for its target OS and CPU. Use the Linux build
inside WSL. Install the signed-in Codex CLI separately. Extract the matching
archive, keep the folder in place and run these commands from that folder.

```sh
codex plugin marketplace add .
codex plugin add nightrunner@nightrunner
```

Open a fresh Codex session. The plugin uses its bundled executable. No system
Node installation is required for the plugin.

### Source installation

With Node.js 22+ and a signed-in Codex CLI on your PATH, run these commands
once from any directory. Codex fetches Nightrunner from GitHub for you.

```sh
codex plugin marketplace add TjWheeler/codex-nightrunner
codex plugin add nightrunner@nightrunner
```

Open a fresh Codex session in the project you want to work on.

<details>
<summary>Already installed from a different source?</summary>

Run `codex plugin marketplace list` to check where `nightrunner` points.
If it points to an old local copy, stop any active runs, remove the old
registration, then repeat the two install commands above.

```sh
codex plugin remove nightrunner@nightrunner
codex plugin marketplace remove nightrunner
```

</details>

## Update Nightrunner

Run the commands in the environment where you installed the plugin. For
WSL, use a shell inside your Linux distribution.

**GitHub installation** — Refresh the marketplace and reinstall the latest
version from it.

```sh
codex plugin marketplace upgrade nightrunner
codex plugin add nightrunner@nightrunner
```

**Portable installation** — Replace the extracted package with the new
build at the same path, then run this command.

```sh
codex plugin add nightrunner@nightrunner
```

Run `codex plugin list` to verify the installed version, then open a fresh
Codex session to load the updated tools.

## Tools

Codex calls these tools directly. Each takes the absolute project path as
`cwd`. The optional terminal interface below is for manual use.

| Tool | Purpose |
| --- | --- |
| start | Launch a background worker with a task and optional settings. |
| handover | Pass the current task and note to a fresh worker, or request a running worker to hand over. |
| status | Read progress, thread IDs, accepted turns, questions and errors. |
| stop | Request a stop by run ID or name. |
| resume | Restart a paused or interrupted worker. |
| configure | Inspect or change user, project or run settings. |

## Manual handover

> Use Nightrunner to hand over this conversation. Include the decisions,
> open questions and files we reviewed. Continue the design review only.

Call `handover` once with `task` and `note`. The current chat counts as
session 1. Session 2 is the first worker and receives those two fields.
The caller stays open. The full transcript and interactive UI do not move.
A session limit of at least two is required.

For an **existing running worker**, supply `run` instead. The tool asks that
worker to finish safely with a continuation note. It can still finish or
block. Requests expire when the session changes. The tool waits up to ten
seconds for delivery. Check `status` if pending. An accepted turn means
Codex accepted the prompt. Only the worker's response can confirm review.

## Start a run

Ask Codex in the target directory.

> Use Nightrunner to start a run called docs with a 150k budget and at most
> 5 sessions. Work through plans/docs.md one phase per session. Update the
> checklist, run the documentation tests and stop if you need a decision.

Ask for “Nightrunner status”, “Stop the docs Nightrunner run” or “Resume the
docs Nightrunner run” in the same directory. Keep the run ID if you reuse names.

Workers request the `workspace-write` sandbox and `never` approval policy.
They can edit files and run commands unattended. Requests for interactive
approval are declined. Use a trusted checkout, review changes and give
concurrent runs separate worktrees if their edits could collide.

### Terminal

To run the script directly, use the installed plugin root printed by
`codex plugin add` in place of `/path/to/plugin` below. Run it from the
target directory. The `--` separates run settings from the task. Quote the
task for your shell.

```sh
node /path/to/plugin/nightrunner.js start docs budget=150k sessions=5 -- "Work through plans/docs.md"
node /path/to/plugin/nightrunner.js status
node /path/to/plugin/nightrunner.js stop docs
node /path/to/plugin/nightrunner.js resume docs
```

The terminal runs in the foreground by default. Press Ctrl+C to pause.
Add `--background` before `--` on start or after the name on resume to
detach the worker. The skill uses background mode. Some hosts restrict
background processes or access to the Codex home directory. Use a foreground
terminal in that case. Set `NIGHTRUNNER_CODEX` to a native Codex executable
path if automatic discovery fails.

## Handovers and recovery

| Outcome | What happens |
| --- | --- |
| continue | Start a fresh thread with the note, unless the session cap has been reached. |
| complete | End the run and show the summary. |
| blocked | End the run and show the question. Start a new run with the answer. |

Only the main thread's structured final response can advance a run. A note
can contain up to 8,000 characters. The prompt identifies it as context
from the previous session. A malformed response or unexpected error pauses
the run for inspection.

Use `status [name-or-id]` to see token usage, settings, retry time, errors and
the latest handover. There are no desktop or phone notifications.
Use `resume` for a paused or interrupted run. It reopens the saved thread
when available. Check the working tree after interruptions. A live run
cannot be taken over. An explicit `stop` ends the run, including any wait.
Stopping does not undo edits.

## Settings

| Start option | JSON field | Default |
| --- | --- | --- |
| `budget=150k` | `budget` | 200,000 tokens |
| `sessions=10` | `maxSessions` | 25 sessions |
| `wait=off` | `usageWait` | true |

The first matching value wins, in order of run, project
(`.codex/nightrunner.json`), user (`$CODEX_HOME/nightrunner.json`, normally
`~/.codex/nightrunner.json`) and built-in default. Project and user settings
are captured at start. For example, using the script path from above, run
`node /path/to/plugin/nightrunner.js configure project sessions=10`.
Replace `project` with `user` or a run ID to change scope. Use
`sessions=default` to remove an override. Run changes are picked up at the
next progress update or turn boundary. Stop a sleeping run to cancel its wait.

The budget is a reminder. Nightrunner checks the latest token usage reported
by Codex and sends at most one steering message per session. Codex may
finish, compact context or exceed the budget before acting on it. A session
limit stops further handovers and preserves the final note.

On a reported usage or rate limit, the runner retries in the same thread
two minutes after the latest exhausted window resets, or after 30 minutes
when the reset is unknown. The total wait is capped at six hours per
interruption. With `wait=off` the run pauses. A successful turn reporting an
exhausted window stops further sessions. **These checks cannot guarantee a
spending limit.** Providers can omit usage information and charges may
already have occurred.

Run records under `$CODEX_HOME/nightrunner/` are grouped by a hash of the
working directory. They include the original task, thread ID, settings,
errors and latest note in plain text. They stay on disk after completion.
Codex also keeps its own thread history. Avoid putting secrets in tasks.

### Filesystem safeguards

Opening a project does not start a worker or migrate Claude run files.
Nightrunner ignores the checkout's `.nightrunner/` directory. Only an
explicit `configure project` update writes project settings. Starting a
run reads those settings.

Keep `CODEX_HOME` in a trusted, absolute directory outside the project,
normally `~/.codex`. The runner rejects a linked home directory, symlinks
and junctions in its storage directories, and linked or non-regular settings
and state files. It uses exclusively created temporary files for updates.
If a check fails, inspect the path before retrying. These checks address
links present in a checkout. They do not protect against a local process
actively swapping directories during an operation.

## Development

To test a local checkout alongside the GitHub installation, set
`CODEX_HOME` to a separate directory outside the checkout in your test shell.
From the repository root, run `codex plugin marketplace add .` followed by
`codex plugin add nightrunner@nightrunner`. Both copies share a marketplace name.

```sh
npm run check
npm test
npm run portable
```

Build with an official Node distribution including its LICENSE. The portable
marketplace is written to `dist/nightrunner-<platform>-<arch>`. CI packages
Windows, Linux and macOS separately. To test discovery with an isolated
Codex home, run `node scripts/probe.js <native-codex-path> <marketplace-path>`.

Set `TEST_CODEX=1` for the optional integration test. It runs the installed
CLI with an isolated Codex home and a local mock Responses server, then
checks the thread IDs, prompt, note and token counts across two sessions.
No live model or paid account is needed for the tests.

## License

MIT
