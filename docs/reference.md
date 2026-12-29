# Reference

Commands, settings, storage, the HTTP API and security. The page format and the response are in [pages.md](pages.md).

`create` checks a page, writes it to the store and starts a local server if none is running. The server only reads and writes files in the store, so stopping it loses nothing, and `read`, `list` and `watch` work without it.

## Commands

| Command | What it does |
|---|---|
| `create <file\|->` | Publishes a page and prints its URL. `-` reads standard input. |
| `update <id> <file\|->` | Publishes a new revision and prints the URL. |
| `read <id>` | Prints the latest response. |
| `list` | Prints every page: ID, revision, status and title. Pending ones come first. |
| `watch <id>`, `watch --all` | Prints events, one JSON object per line. |
| `archive <id>` | Marks a page as archived. It stays readable but takes no more answers. `update` makes it pending again. |
| `serve` | Starts the server in the background if needed. |
| `config list`, `get <key>`, `set <key> <value>`, `unset <key>` | Reads or changes `config.json`. |
| `doctor` | Checks Node, the server, the public URL and Tailscale Funnel. Exits with 1 only if Node is older than 22. |

Flags are `--name value` or `--name=value`. A command that fails prints one line to standard error and exits with 1.

| Flag | Commands | Meaning |
|---|---|---|
| `--store <dir>`, `--port <n>`, `--public-url <url>`, `--auth-token <token>`, `--safe-html` | all | See [Settings](#settings). |
| `--json` | `create`, `update`, `list` | Prints JSON. For the first two: `id`, `rev`, `url`, `localUrl`, `inbox`, `store`. |
| `--title`, `--session`, `--harness`, `--mode`, `--summary`, `--tags a,b` | `create`, `update` | Override the frontmatter. |
| `--asset-root <dir>` | `create`, `update` | Where relative image paths start. The default is the file's folder, or the current one for `-`. |
| `--no-copy-assets` | `create`, `update` | Serves images from where they are instead of copying them. They must be inside the asset root. Pass it on every update. |
| `--no-serve` | `create`, `update` | Doesn't start the server. |
| `--open` | `create`, `update` | Opens the URL in this machine's browser. |
| `--note <text>` | `update` | Kept in the revision's `diff.json`. |
| `--format json\|markdown\|both` | `read` | The default is `json`. |
| `--rev <n>` | `read` | Only that revision's response. |
| `--submission all` | `read` | Every response, oldest first, as a JSON list. |
| `--include-source` | `read` | Adds the page's source when there is no response yet. |
| `--pending`, `--submitted`, `--archived`, `--all` | `list` | Filter by status. |
| `--session <text>` | `list`, `watch --all` | Filter by session. |
| `--foreground`, `--status`, `--stop` | `serve` | Runs in this terminal, prints its health, or stops it. |

`read` looks at every revision, so after `update` it prints the previous revision's response until the new one is answered. Check `revision`, or pass `--rev`. With no response yet, JSON output is the page's details and any draft, and Markdown output is `No submission yet.`

### watch

| Flag | Meaning |
|---|---|
| `--once` | Exit after the first event. The exit code is 2 if the user dismissed the page. |
| `--since-rev <n>` | Ignore responses to earlier revisions. The default is 1. |
| `--after <ISO time>` | Ignore responses submitted at or before this time. |
| `--events <list>` | Comma-separated: `submit` (default), `create`, `update`, `archive`, `draft`. `draft` needs the server. |
| `--timeout <seconds>` | Stop after this long, with exit code 0 and no output. The default is to wait forever. |

Responses already in the store are printed first, so nothing is missed between `create` and `watch`. This also means that after a user dismisses a page and reopens it, `watch` prints the dismissal again: pass its `submitted_at` as `--after`.

```json
{"event":"submitted","id":"g_abcdefghijklmnop","rev":1,"submissionId":"v1-20260102T030405678Z-0a1b2c","path":"/path/to/submissions/v1-20260102T030405678Z-0a1b2c.json","status":"submitted","summary":"2 overrides, 1 annotations"}
```

`created`, `updated`, `archived` and `draft` events have `id`, `rev` and `session`.

## Settings

A flag wins over an environment variable, which wins over `config.json` in the store.

| Flag | Variable | `config.json` | Default |
|---|---|---|---|
| `--store` | `QSHEET_DIR` | | `$XDG_STATE_HOME/qsheet`, or `~/.local/state/qsheet` |
| `--port` | `QSHEET_PORT` | `port` | `4242` |
| `--public-url` | `QSHEET_PUBLIC_URL` | `publicUrl` | `http://127.0.0.1:<port>`. `auto` asks Tailscale Serve. |
| `--auth-token` | `QSHEET_TOKEN` | `token` | none |
| `--safe-html` | `QSHEET_SAFE_HTML=1` | `safeHtml` | off |
| | | `accent` | teal. A hex color, also set from the top bar. |

A running server follows `accent` and `publicUrl` in `config.json` as they change, unless a flag or variable set the public URL when it started. It keeps its other settings. After changing one of those, run `qsheet serve --stop`; the next `create` starts it again. One server serves one store: using a second store on the same port is an error. The CLI replaces a running server of a different version by itself.

## Using it from another machine

The server only listens on `127.0.0.1`. Either forward the port and open `localUrl`:

```sh
ssh -N -L 4242:127.0.0.1:4242 you@remote
```

or put a private HTTPS address in front of it, such as Tailscale Serve, and set that as `publicUrl`. The address may have a path. Requests for any other host name are refused, so the server has to know its public URL. Don't expose it to the public internet.

## Keyboard

Shortcuts are off while typing in a field, except those with `⌘` (or `Ctrl`) and `Esc`.

| Where | Keys |
|---|---|
| Anywhere | `[` sidebar, `P` payload, `⌘↵` submit, then next canvas. `Esc` leaves a field or closes what's open. |
| Prose | `M` annotates the selection or the focused piece. |
| Question | `M` adds a note to the question that has focus. |
| Annotation, any note, comment | `↵` or `⌘↵` saves it. It never submits the page. |
| Choice | Arrows move, `Space` or `↵` picks, `O` goes to Other. |
| Triage row | `J` `K` or `↓` `↑` move. `1`–`9` or the action's `key` picks and moves on. `N` note, `R` rationale. |
| Ranking, plan | `↑` `↓` move between rows, `⇧↑` `⇧↓` move the row. In a step's text, `↵` starts another below it. |
| Fields, table cell | `↵` confirms the value and goes to the next one, or to the cell below. |
| Compare | Arrows move, `Space` or `↵` picks, `E` edits. |
| Edit in a diff | `A` accepts, `R` rejects and moves on, `N` comments. `J` `K` or `↓` `↑` move. |
| Draft | `⌘P` switches Write and Preview. `⇧⌘C` copies the text. |
| Gallery | `←` `→` variant, `↑` `↓` screen, `Space` opens the image, `↵` picks, `N` note, `C` compares two, `B` blind labels where `allow_unblind` is on. With nothing focused, these go to the gallery last used, or the first in view. |
| Matrix | `T` swaps the axes. `1` `2` `3` set the thumbnail size. |
| Open image | The gallery keys, and `F` for fit or actual size. |

## Store

```
config.json            settings
daemon.json            the running server's pid, port, version and start time
daemon.lock            held while a server is being started
daemon.log             its output
canvases/<id>/
  meta.json            title, status, current revision, asset root and the other frontmatter values
  latest.md            the current source
  draft.json           answers in progress; removed on submit, kept on dismiss
  write.lock           there only while something is changing this page
  revisions/vN.md      the source of each revision
  revisions/vN.assets.json   image paths as written, and the URLs they are served from
  revisions/vN.diff.json     what changed since the revision before, and the answers it flagged
  revisions/vN.draft.json    the answers when the next revision replaced this one
  submissions/vN-<UTC time>-<random>.json   each response; never changed
  assets/              copied images
```

An ID is `g_` and 16 random base32 characters. `status` is `pending`, `submitted`, `cancelled` or `archived`. Every write goes to a temporary file that is then renamed, so readers never see half a file.

## HTTP API

Errors are `{ "error": "message" }`. `POST` and `PUT` need `Content-Type: application/json` and `X-Qsheet-Request: 1`, with at most 4 MB of body.

| Request | What it does |
|---|---|
| `GET /` | The Inbox. |
| `GET /c/:id` | A page. `?rev=N` shows an old revision, read-only. |
| `GET /c/:id/assets/*` | Images copied into the store. |
| `GET /c/:id/files/*` | With `--no-copy-assets`, the images a revision of the page shows. 404 for any other file. |
| `GET /assets/*` | The files in `dist/`, compressed. With the current `?v=` they are cached for good, otherwise checked each time. |
| `GET /api/health` | `ok`, `version`, `root`, `build`, `pid`, `uptimeMs`, `pending`, `store`. |
| `GET /api/canvases` | The `meta.json` of every page. Filter with `?status=` and `?session=`. |
| `GET /api/canvases/:id` | `meta`, `document` (parsed), `markdown`, `draft`, `submission`, `diff`, `rev`, `readonly`. Takes `?rev=N`. |
| `PUT /api/canvases/:id/draft` | Saves `{ rev, blocks, annotations, general_note }`. 409 if `rev` isn't current or the page is archived. The page also sends `tab`, and gets a 412 if another tab saved since. |
| `POST /api/canvases/:id/draft/merge` | Adds unsaved answers to the draft: `{ rev, base, model }`, where `base` is what they were before the edits in `model`. `rev` may be an older revision. Returns the merged draft. |
| `POST /api/canvases/:id/submit` | Takes the draft's fields, `duration_ms`, and `status: "cancelled"` to dismiss. Returns `submission`, `path`, `submissionId`. 400 for an answer the page doesn't allow, 409 for an old revision or an archived page. |
| `POST /api/canvases/:id/reopen` | Undoes a dismissal. 409 for any other status. |
| `POST /api/canvases/:id/archive` | Archives. |
| `PUT /api/settings/accent` | `{ "accent": "#2563eb" }`, or `null` for the default. |
| `POST /api/admin/shutdown` | Stops the server. 409 while a submission is being saved. |
| `GET /api/events`, `GET /api/canvases/:id/events` | Server-sent events for every page, or one. |

The events are `canvas.created`, `canvas.updated`, `canvas.submitted`, `canvas.archived`, `submitted` and `draft`. Each has JSON data with `event`, `id`, `rev` and `session`. `submitted` also has `path`, `submissionId` and `status`, so it tells a dismissal from a submission. Changes made by the CLI are sent too.

## Security

- **Other websites** can't reach the server. The `Host` header must be loopback or the public URL's, writes need the two headers above, and `Origin` and `Sec-Fetch-Site` are checked when present. No CORS headers are sent.
- **Other people on the machine** can, unless you set a token. Then every request needs `Authorization: Bearer <token>` or the `qsheet_auth` cookie. `create` adds `?t=<token>` to `url` (not to `localUrl` or `inbox`), and opening it sets the cookie and redirects to the plain address.
- **A page's author is trusted.** HTML in prose runs with the page's access. Safe HTML sanitizes prose with DOMPurify and blocks inline event handlers. It is fixed when a page is created, or applies to every page if the server has it on. `qsheet:html` blocks are always sandboxed.
- **Nothing loads from other sites.** The content security policy allows only the server itself and `data:` and `blob:` URIs for images, fonts and media.
- **Files** are served only from the store's copies and, with `--no-copy-assets`, the images the page shows. `..` and symlinks that lead outside are refused.

## Not built

- `qsheet render`, for a standalone HTML file. The command only prints an error.
- Switching an open page to a new revision without a reload, and showing what changed between revisions.
