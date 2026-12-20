# Kyu Command History

A history button next to the console input of every server. It lists the commands sent to the console, who sent each
one and when, so a team running a server together can see what was done and run it again.

- Click a command to put it back in the console input, or use the buttons to copy it or run it again.
- Entries come from the server's activity log (`server:console.command`), so they include every user and API key.
  Wings reports activity to the panel up to a minute late; commands sent from your own browser show up straight away
  as pending until then. If the activity never arrives (some Wings builds do not report console commands), they stay
  in the list marked as not in the activity log.
- Users without the `activity.read` permission see only the history their browser keeps, the same one the console
  uses for the arrow keys.

No settings, no database tables and no changes to Pterodactyl's files: it uses the console's Blueprint component slot.

## Requirements

- Pterodactyl 1.15.x
- Blueprint `beta-2026-08` or later

## Install

Download `kyucommandhistory.blueprint` from the releases, put it in your Pterodactyl folder and run:

```sh
blueprint -install kyucommandhistory
```

Remove it with `blueprint -remove kyucommandhistory`.

## Development

The extension lives in `command-history/`, laid out as Blueprint expects. The rest of the repository is for
development only and does not ship in the package.

```sh
npm ci
npx prettier --check . && npx eslint .   # style and lint
bash tools/check-placeholders.sh          # no Blueprint placeholders in the code by accident
bash tools/package.sh                     # dist/kyucommandhistory.blueprint from HEAD
```

`tools/check-types.sh` type-checks the component inside a disposable Pterodactyl clone with Blueprint and
`node_modules`; CI runs it on every supported version.

Support and feedback: https://discord.gg/cqkNk6KCNW

## License

MIT. See [LICENSE](LICENSE).
