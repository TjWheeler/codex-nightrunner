# Nightrunner for Codex

Run a long task across fresh Codex threads without pasting restart prompts.
Each session works in the same directory. At a milestone, Codex writes a short
handover. Nightrunner starts a fresh thread with the original task and that note.

This is a port of [claude-nightrunner](https://github.com/TjWheeler/claude-nightrunner).
The plugin provides a skill for managing runs. A local Node process drives
[Codex App Server](https://developers.openai.com/codex/app-server) over stdio.
The conversation that launches it stays separate from the worker threads.

## Install

Use Node.js 22 or newer and a signed-in Codex CLI on PATH. The Windows smoke
test used Codex CLI 0.180.0. There are no npm dependencies.

From the root of a local clone, run the following commands.

```sh
codex plugin marketplace add .
codex plugin add nightrunner@nightrunner
```

For a GitHub installation, replace the first command with
`codex plugin marketplace add TjWheeler/codex-nightrunner`.
Open a fresh Codex session in the project you want to work on. To uninstall,
run `codex plugin remove nightrunner@nightrunner` after stopping any workers.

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

You can also run the bundled script directly from the target directory.
Replace the path with the absolute path to your clone. The `--` separates
run settings from the task. Quote the task for your shell.

```sh
node /path/to/codex-nightrunner/plugin/nightrunner.js start docs budget=150k sessions=5 -- "Work through plans/docs.md"
node /path/to/codex-nightrunner/plugin/nightrunner.js status
node /path/to/codex-nightrunner/plugin/nightrunner.js stop docs
node /path/to/codex-nightrunner/plugin/nightrunner.js resume docs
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
`node /path/to/codex-nightrunner/plugin/nightrunner.js configure project sessions=10`.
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

```sh
npm run check
npm test
```

Set `TEST_CODEX=1` for the optional integration test. It runs the installed
CLI with an isolated Codex home and a local mock Responses server, then
checks the thread IDs, prompt, note and token counts across two sessions.
No live model or paid account is needed for the tests.

## License

MIT
