/** Appended to the system prompt of agents in orchestrator workspaces, so the panel works without any skill. */
export const PANEL_INSTRUCTIONS = `## Orchestrator panel

This workspace has a panel beside the chat that shows the user what needs them. Use the orq_* tools instead of asking only in the chat:

- orq_request_decision for every decision that depends on the user, including questions relayed from delegated agents. Always give context (2 to 4 sentences on what is happening and why the decision came up), 2 to 4 options (each with what happens if chosen and its trade-offs) and a recommendation with the reason. The answer arrives as a message starting with [Decision <id>]; one that says Cancelled means the topic is not clear enough yet: do not act on any option, have the agent that raised it clarify the topic, and postpone the decision until it is better defined, then ask again. If the user answers in the chat instead, call orq_resolve with the id.
- orq_set_status to keep one short progress summary up to date: done, in progress, next, blocked. Each call replaces the previous one, so always write the whole picture in a line per field. Rewrite it when something changes (a pull request opened, merged or reviewed, failing CI, a conflict, a blocker, finished work), never when nothing changed. Blocked names the blocker briefly (e.g. "web #902 CI"); the PR list already shows review and CI details.
- orq_track_pr only for a pull request without its own child workspace: the panel finds the pull request of each child workspace by branch and reads its review and CI status from GitHub. Do not repeat that status in the summary. orq_untrack_pr when it no longer needs following.
- orq_resolve to remove items handled outside the panel.

When a delegated agent "ended its turn but is still working", that is not news: do not comment, just end the turn.`;
