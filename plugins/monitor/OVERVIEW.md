Shows the Datadog health of every service in a tab beside the chat, with what needs attention first. It adds nothing to the sidebar.

"All" lists production services only; other environments are reached by picking the project. Services that need attention come first as highlighted cards: an unmuted monitor in Alert or Warn, or error logs in the last hour at least twice the same hour yesterday (and at least 20). Then come healthy production services with their errors per hour. Environments follow common naming conventions: a service is production when its name has prd, prod or production, or its monitors are tagged with such an environment; sbx, sandbox, hml, homolog, stg, staging, qa, dev and development mark non-production.

Pick a project, or tap a card, to see it in detail: its status, its monitors that are not OK with state and age, and its error logs in the last hour against the same hour yesterday with a bar per hour for the last 24 hours. In the workspace of a project that has a service, the tab opens on that project. Everything links to Datadog.

How services are grouped: a monitor belongs to its service tag, or else to the first service-like word of its title. Production name variants are one service (checkout and checkout-prd); monitors of a non-production environment get a row of their own, so a sandbox alert never counts as production. A workspace's project uses its own name, or the services listed for it in the settings.

Setup: the Datadog CLI `pup` on the daemon's machine, logged in with `pup auth login`. With several named pup logins, put the one to use in the plugin settings; a single login is used as is. The login needs read access to monitors and logs. Requires Paseo 0.17.5 or later; works on desktop, web, iOS and Android.

Settings: the pup session name, the services of each project, and how often to check (5 minutes by default).

Data: the daemon runs `pup` with your login, one call at a time. Per period it reads the monitor list and two error log counts grouped by service, shared by every open tab, plus three counts for a project opened in detail. Only counts and monitor names reach the app; log text is never read. pup keeps its login in the system keyring: while the keyring is locked, the plugin gives up after 30 seconds, says so, and waits a minute before calling again.
