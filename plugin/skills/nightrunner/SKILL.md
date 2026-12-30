---
name: nightrunner
description: Start, hand over, inspect, stop, resume or configure a Nightrunner run across fresh Codex threads when the user explicitly requests Nightrunner.
---

Use the Nightrunner MCP tools directly with the current project's absolute path as cwd. Never construct shell commands, scripts, polling loops or editor links. If tools are unavailable, report that and stop.

- For "hand over this conversation" call handover once with task and note. Include the authorized objective and constraints in task. Put progress, decisions, unresolved questions, file references and next steps in note. The current conversation counts as session 1. Do not call start first or ask a worker to simulate a handover.
- For a running worker call handover with its run ID only (and cwd). Check status to resolve names. Ask if ambiguous. Never create another run as a retry. A request is pending until the next session accepts the turn. Report the run ID, session, state, thread ID if available and any question or error. Acceptance means delivery to Codex. Only claim the worker confirmed receipt if its reply says so. The original chat stays open.
- Call start only on explicit request with a concrete task. For "start and hand over this chat" use the single handover call above.
- Use status for progress, stop to stop, resume for paused or interrupted runs and configure for requested settings only. A blocked run has ended. Show its question.
- Report storage errors without bypassing safeguards. Workers use the same checkout with workspace-write and approvals disabled. Do not perform the delegated task concurrently. Inside a worker return the requested structured outcome directly and never launch another run.
