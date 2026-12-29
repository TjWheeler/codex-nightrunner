---
name: nightrunner
description: Start, inspect, stop, resume or configure a Nightrunner run across fresh Codex threads when the user explicitly requests Nightrunner.
---

Run Node 22+ from the user's project directory. Resolve ../../nightrunner.js relative to this SKILL.md and use its absolute path as RUNNER. Keep the working directory unchanged.

Use the runner for settings and state changes. If it rejects a linked path or unsafe Codex home, report the error. Do not follow the link, edit its target, or bypass the check.

- Start only on explicit request. Obtain a concrete task first. Run `node RUNNER start [name] [budget=150k] [sessions=25] [wait=on] --background -- "task"`. Pass the user's task as one safely quoted literal argument. Never interpolate task text into executable shell code.
- Use `node RUNNER status [name-or-id]` to check progress and report the run ID, session, state and any question or error. Confirm the background process started. If the environment prevents launching Codex or keeping it alive, explain the error and provide the foreground terminal command without --background.
- Use `node RUNNER stop [name-or-id]` to stop, or `node RUNNER resume [name-or-id] --background` to recover an interrupted run. Ask which run if ambiguous.
- Use `node RUNNER configure project|user|ID budget=150k sessions=25 wait=on` with only requested settings. Use default as a value to remove a saved preference.

Runs launch separate local Codex threads with workspace-write and approvals disabled. They share the checkout. Do not also perform the task in the calling thread or recursively start a run inside a worker.
