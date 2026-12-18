# Paseo plugins

[Paseo](https://paseo.sh) plugins, one per folder under `plugins/`. All of them need Paseo 0.17.5 or
later with plugins enabled (Settings → Plugins → Enable plugins). Plugins are trusted, unsandboxed
code: read the source before installing.

## Orchestrator panel

A tab beside the chat for orchestrating an implementation across several pull requests: PR review
and CI status, decisions waiting for you, and a short progress summary.

![Orchestrator panel](plugins/orchestrator/docs/images/panel.png)

**Requires** the [GitHub CLI](https://cli.github.com) (`gh`), logged in on the daemon's machine.

```bash
paseo plugin install github:franciscomxs/paseo-plugins:plugins/orchestrator
```

[Details](plugins/orchestrator/README.md)

## DD Monitor

The Datadog health of every service in a tab beside the chat, with what needs attention first.

![DD Monitor](plugins/monitor/docs/images/panel.png)

**Requires** the [Datadog CLI](https://github.com/DataDog/pup) (`pup`), logged in on the daemon's
machine with read access to monitors and logs.

```bash
paseo plugin install github:franciscomxs/paseo-plugins:plugins/monitor
```

[Details](plugins/monitor/README.md)

## License

[MIT](LICENSE)
