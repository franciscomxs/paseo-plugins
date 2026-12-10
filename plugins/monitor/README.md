# DD Monitor for Paseo

A [Paseo](https://paseo.sh) plugin that shows the **Datadog health of every service** beside the
chat, with what needs attention first, so an alert never waits unnoticed while you work elsewhere.

![The Health tab beside the chat](docs/images/panel.png)

## What it does

- **Health tab** in the Explorer, next to Files and Changes, the same in every workspace. Nothing
  is added to the sidebar.
  - **Project picker:** All, or one project. In the workspace of a project that has a service, the
    tab opens on that project; elsewhere it opens on All.
  - **All** (production only; other environments through the project picker):
    - **Needs attention:** highlighted cards for services with an unmuted monitor in Alert or Warn,
      or error logs in the last hour at least twice the same hour yesterday (and at least 20).
      Each card shows the counts and the most severe monitor.
    - **Production:** every production service, in alert or not, with its errors per hour. Drag a
      line by its grip to order the list; drag the **Others** separator below the services you
      follow, and the rest folds under it. The order is saved in the plugin settings.
    - Tick several services and press **View details** to see them one under the other.
  - **One project** (or several, one section each), with **‹ All** to go back in one click: its status, its monitors that are not OK (most severe first, muted last) with
    state and age, and its error logs: last hour, same hour yesterday, the change, and one bar per
    hour for the last 24 hours. Counts only; log text is never read.
  - Links to Datadog for each monitor, the monitor list and the error logs.
  - A **Refresh** button that skips the cache.

## Requirements

- Paseo 0.17.5 or later, on the daemon and on every app that connects to it.
- The Datadog CLI [`pup`](https://github.com/DataDog/pup) on the daemon's PATH, logged in with
  `pup auth login`, with read access to monitors and logs.
- Plugins enabled on the daemon (Settings → Plugins → Enable plugins). Plugins are trusted,
  unsandboxed code: read the source before installing.

## Install

```bash
paseo plugin install github:franciscomxs/paseo-plugins:plugins/monitor
```

The client code runs on desktop, web, iOS and Android.

## Set up

With one pup login, nothing to set: the plugin uses it, named or not. With several named logins
(`pup auth login --org acme`), set **pup session** to the one to use in Settings → Plugins → DD Monitor.
The daemon does not read your shell's `DD_ORG`.

### How services are grouped

The plugin has no list of services: it builds one from your monitors and error logs, using common
environment naming conventions.

- A monitor belongs to its `service:` tag, or else to the first word of its title that looks like a
  service: lowercase with a hyphen, such as `checkout-prd` in `checkout-prd panic`. Monitors with
  neither are left out.
- Production name variants are one service: `checkout`, `checkout-prd`, `checkout-prod` and
  `checkout-production` are shown as **checkout**. The separator may be `-`, `_` or `.`.
- A service is production when one of its names has `prd`, `prod` or `production` as a segment, or
  one of its monitors is tagged `env:prd`, `env:prod` or `env:production`.
- A monitor tagged with a non-production environment (`env:sandbox`, `env:staging`, `env:dev`…)
  gets its own row (`checkout-sbx`), so those alerts never count as production. Long and short
  spellings are one row: `-sandbox` and `-sbx`, `-homolog` and `-hml`, `-staging` and `-stg`.
- Error logs are `status:error`, counted per Datadog service and added up per row.

A workspace's project is matched by its name (project `checkout` → service `checkout`). When the
names differ, list the project's services in **Services per project**, one line per project:

```text
billing = billing-api, billing-worker
```

## Settings

Settings → Plugins → DD Monitor (cog):

| Setting | Default | Effect |
|---|---|---|
| pup session | empty | Named pup login passed as `--org`. Empty uses pup's only named login, if there is just one, else pup's default login. |
| Services per project | empty | `project = service, service` per line, for projects whose name is not their service. Invalid lines are ignored and flagged. |
| Check every (minutes) | `5` | How often the tab asks again (1 to 1440). |

Settings are stored on the daemon. The order of the production list is stored there too, set by
dragging in the tab; changing it does not read Datadog again.

## How it works and what data it touches

- The daemon side runs `pup` with your login, one call at a time: parallel calls could each refresh
  the OAuth token and log the session out.
- Per period it makes one `monitors list` call and two `logs aggregate` counts grouped by service,
  shared by every open tab; one `auth status` call (once, for the Datadog site of the links); and
  three `logs aggregate` counts for a project opened in detail. All counts read indexed logs.
- Results are cached in memory for the check period; a failed call is not cached. The Refresh
  button reads again.
- Only monitor ids, names, states and log counts reach the app. Nothing is written to Datadog, and
  pup is the only thing that talks to the network.

## Known limitations

- pup keeps its login in the system keyring. While the keyring is locked, pup waits for it: the
  plugin gives up after 30 seconds, says so in the tab, and makes no new call for a minute.
- The environment conventions are fixed: `prd`/`prod`/`production` are production; `sbx`/`sandbox`,
  `hml`/`homolog`, `stg`/`staging`, `qa` and `dev`/`development` are not. A monitor tagged with any
  other environment is counted in its service's main row.
- A workspace outside a git project has no project of its own; its tab opens on All.
- Log counts read indexed logs only; logs excluded from indexes are not counted. Grouped counts
  cover up to 500 services.
- The monitor list is read up to 1000 monitors.
- A monitor that names its service neither in a tag nor in its title is left out. Add a
  `service:` tag to it in Datadog, or rename it.
- "No Data" monitors are listed but do not change the status.

## Development

```bash
cd plugins/monitor
npm install
npm run check                      # typecheck + tests
npm run coverage                   # tests with line coverage of shared/ and server/
paseo plugin install "$PWD"        # install this plugin folder
paseo plugin reload paseo-plugin-monitor   # after each change
paseo plugin logs paseo-plugin-monitor
```

Layout:

| Path | Runs in | Contents |
|---|---|---|
| `shared/rpc.ts` | both | Overview and report schemas, RPC contracts |
| `shared/health.ts` | both | Grouping, environment conventions, state and priority rules |
| `shared/settings.ts` | both | Settings schema and the services-per-project map |
| `shared/order.ts` | both | Saved list order, the Others separator and where a dragged line lands |
| `server/pup.ts` | daemon | `pup` runner: one call at a time, timeout, cool-down, readable errors |
| `server/datadog.ts` | daemon | Parsing of pup's monitor and log answers |
| `server/health.ts` | daemon | Cached health reader behind the RPCs |
| `client/` | app | Health tab (overview, project picker, detail), settings screen, translations |
| `test/` | Node | Unit tests of `shared/` and `server/` (`npm test`) |

UI strings are in `client/i18n.ts` (English and Brazilian Portuguese).

## License

[MIT](../../LICENSE)
