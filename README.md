# Paseo plugins

[Paseo](https://paseo.sh) plugins, one per folder under `plugins/`. All of them need Paseo 0.17.5 or
later with plugins enabled (Settings → Plugins → Enable plugins). Plugins are trusted, unsandboxed
code: read the source before installing.

## Orchestrator panel

A tab beside the chat for orchestrating an implementation across several pull requests: PR review
and CI status, decisions waiting for you, and unread updates.

![Orchestrator panel](plugins/orchestrator/docs/images/panel.png)

**Requires** the [GitHub CLI](https://cli.github.com) (`gh`), logged in on the daemon's machine.

```bash
paseo plugin install github:franciscomxs/paseo-plugins:plugins/orchestrator
```

[Details](plugins/orchestrator/README.md)

## License

[MIT](LICENSE)
