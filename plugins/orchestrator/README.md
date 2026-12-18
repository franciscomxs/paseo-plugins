# Orchestrator panel for Paseo

A [Paseo](https://paseo.sh) plugin for **orchestrating an implementation across several pull
requests**. One orchestrator agent splits a task into PRs, opens one workspace per PR with its own
agent, and follows them all until they merge.

Feedback from many workspaces lands in a single chat, and decisions get buried. This plugin pins
what needs you in a tab beside the chat: the pull requests and their review status, the decisions
waiting for you, and the news worth reading. Nothing waits for hours unnoticed.

![The Orchestrator tab beside the chat](docs/images/panel.png)

## What it does

- **Orchestrator tab** in the Explorer, next to Files and Changes, with these sections:
  - **Progress:** at the top, one short summary the orchestrator rewrites as the work moves (done,
    now, next, blocked), with its age; it turns yellow when it has not been rewritten for a while.
  - **Pull requests:** one row per PR of the orchestrator's workspaces, found
    by each workspace's branch with no action from the agent: a CI icon, the title, one colored status
    (changes requested, unresolved comments, approved, open, draft, merged or closed) checked on
    GitHub by the plugin itself, and links to the PR and to the workspace that implements it. Under
    the title, the workspace's state, highlighted when it waits for permission or failed.
    PRs are grouped by status (merged, closed, open, draft; empty groups hidden), with at most one group open
    at a time, Open by default: clicking an open group closes it, clicking a closed one opens it
    and closes the others. Workspaces without a PR and background workspaces (helpers such as
    advisors or reviewers) are left out.
  - **Waiting for you** (hidden when nothing is pending): decisions the orchestrator asked for, shown in full: the context, 2 to 4
    options with details and trade-offs, and the recommendation. The recommended option comes first and starts selected; press **Confirm**, pick another, write a free reply, or **Cancel** a decision that is not ready to be made (the agent is told to have the topic clarified and to ask again once it is better defined). Only the oldest decision is open; the others wait collapsed and open one by one as each is handled, or with a tap.
- **Agent tools** for every agent, except agents in workspaces created by another agent: `orq_request_decision`, `orq_set_status`,
  `orq_resolve`, `orq_track_pr` and `orq_untrack_pr`.
- **Timeline filters** that hide noise in every workspace: Paseo's "Agent … ended its turn but is
  still working" notices, and any assistant message matching patterns you configure.

![Timeline before and after the filters](docs/images/timeline-filter.png)

## Typical workflow

1. You give the orchestrator a task. It plans the pull requests and opens one workspace per PR,
   each with an agent that implements it.
2. When a PR opens from a workspace's branch, the panel finds it by itself and shows its review and
   CI status, refreshed every few minutes. A PR with no workspace of its own can be added with
   `orq_track_pr`.
3. When a review comment, a conflict or a plan change needs your call, the orchestrator pins it
   with `orq_request_decision`: context, options with trade-offs, and its recommendation. You
   answer from the panel.
4. PR opened, merged or reviewed, failing CI, a blocker: the orchestrator rewrites the progress
   summary with `orq_set_status`, so the tab always holds one short, current picture.
5. A workspace waiting for permission or failing is highlighted in its pull request row.

The plugin does not open, review or merge pull requests: the orchestrator agent does, with its own
tools. The plugin shows what the orchestrator registers, plus the status it reads from GitHub.

## Requirements

- Paseo 0.17.5 or later, on the daemon and on every app that connects to it.
- For the pull request block: the [GitHub CLI](https://cli.github.com) (`gh`) on the daemon's
  machine, logged in with access to the repositories. Only `github.com` is supported.
- Plugins enabled on the daemon (Settings → Plugins → Enable plugins). Plugins are trusted,
  unsandboxed code: read the source before installing.

## Install

```bash
paseo plugin install github:franciscomxs/paseo-plugins:plugins/orchestrator
```

The client code runs on desktop, web, iOS and Android.

## Set up

Nothing to set up: the tab and the tools work in any workspace. Open the Explorer and pick
**Orchestrator**.

Agents in a child workspace, one created by another agent, do not get the tools: they answer to the
agent that delegated to them, which brings decisions to you.

No skill or prompt is needed: along with the tools, the plugin adds short instructions to the
orchestrator's system prompt (`server/instructions.ts`). Decisions go to the panel with context,
options, trade-offs and a recommendation; the progress summary is rewritten when something changes; routine checks and "still
working" notices are not reported.

Agents that were already open pick up the tools and instructions the next time Paseo reopens them, which happens
before their next prompt.

## Settings

Settings → Plugins → Orchestrator panel (cog):

| Setting | Default | Effect |
|---|---|---|
| Hide "still working" notices | on | Hides Paseo's notice that a delegated agent ended its turn but keeps working. |
| Hidden message patterns | empty | One JavaScript regular expression per line. Assistant messages that match are hidden. Invalid patterns are ignored and flagged. |
| Check every (minutes) | `5` | How often tracked pull requests are checked on GitHub. `0` turns automatic checks off; opening the tab still checks once. |
| Highlight as old after (minutes) | `120` | The progress summary turns yellow when the agent has not rewritten it for this long. `0` never highlights it. |

Settings are stored on the daemon. Filter changes apply to messages rendered after saving; other
devices pick them up when they reload the plugin.

## Agent tools

| Tool | Input | Result |
|---|---|---|
| `orq_request_decision` | `question`, `context`, `options` (2–4, each with `label`, `details`, `tradeoffs`), `recommendation` (`option`, `reason`), optional `scope` | Pins the decision. Labels must be unique and the recommendation must be one of them. At most 20 open decisions per agent. |
| `orq_set_status` | `done`, `doing`, optional `next` and `blocked` (one line each) | Replaces the progress summary. |
| `orq_resolve` | `id` | Removes a decision resolved outside the panel. |
| `orq_track_pr` | `pr`: URL or `owner/repo#123`; optional `workspaceId` | Pins the pull request and checks it right away. Without `workspaceId`, the row links the orchestrator's only workspace on the PR's head branch; when several share that branch, none is linked and all stay listed. At most 20 per agent. |
| `orq_untrack_pr` | `pr` | Removes it from the panel. |

`scope` is a short label such as `PROJ-123 · api #42`.

When you answer from the panel, the orchestrator receives a message like:

```text
[Decision d-lq3x9a1b] Retry failed webhooks automatically or surface them for manual replay?
Answer: Retry with backoff
```

and the decision leaves the panel. Each decision takes one answer: once it is sent, the card stops
offering answer buttons, even if removing it fails.

## How it works and what data it touches

- Items live in the orchestrator agent's Paseo metadata, under the `orchestrator.items` key, and
  tracked pull requests under `orchestrator.pullRequests`. They are stored by the Paseo daemon like
  any other agent data.
- The daemon side of the plugin writes each list one change at a time per agent, so the agent
  tools, the panel and the GitHub checks never overwrite each other.
- Your answers are sent to the orchestrator agent as chat messages, and from there to its provider,
  like anything else you type to it.
- The only network calls go to GitHub: the daemon runs `gh api graphql` with your `gh` login to
  find the pull request of each workspace's branch (from the workspace's git remote) and to read
  title, state, draft flag, reviews, review threads and the CI rollup of each PR. Nothing else
  leaves the machine.

## Known limitations

- Tool calls such as "Ran 2 commands" are not filtered: nothing in them says which workflow ran
  them.
- Automatic pull request checks cover agents the plugin has seen since the daemon started (an
  orchestrator agent opening, a PR tool call, or the tab opening). After a daemon restart, statuses
  resume once the orchestrator is used again or you open the tab.
- The tab is per workspace: with several agents in one orchestrator workspace, it shows the pull
  requests, decisions and the latest progress summary of all of them, and each answer goes to the agent that asked.
- Checks go to GitHub one at a time, a PR checked in the last 2 minutes is not asked again, and a
  GitHub rate limit pauses checks for 10 minutes. The warning icon on a row means the status may be
  out of date: the last check failed and none succeeded in the past 15 minutes.
- Comments count unresolved review threads (up to 100 per PR); plain conversation comments are not
  counted. Without required reviews, approval and changes requested come from each reviewer's
  latest review.

## Development

```bash
cd plugins/orchestrator
npm install
npm run check                      # typecheck + tests
npm run coverage                   # line coverage of shared/ and server/
paseo plugin install "$PWD"        # install this plugin folder
paseo plugin reload paseo-plugin-orchestrator   # after each change
paseo plugin logs paseo-plugin-orchestrator
```

Layout:

| Path | Runs in | Contents |
|---|---|---|
| `shared/` | both | Item and pull request schemas, settings, RPC contracts |
| `server/` | daemon | `ListStore` (serialized metadata writes), agent tools, GitHub client and PR monitor |
| `client/` | app | Panel, pull request block, decision card, timeline filters, settings screen, translations |
| `test/` | Node | Unit tests (`npm test`) |

UI strings are in `client/i18n.ts` (English and Brazilian Portuguese). Add a language by copying
the `en` tree.

## License

[MIT](../../LICENSE)
