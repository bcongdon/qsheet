# qsheet

A decision canvas for agents. The name is lowercase, said "cue sheet".

SPEC.md is the locked implementation specification; spec-assets/reference-ui.html is the original mockup and spec-assets/screenshots/ shows the current UI.

- Node 22+ ESM; root package has zero runtime dependencies. CLI imports only Node built-ins and the vendored YAML parser.
- Build: `pnpm --dir web install --frozen-lockfile` then `pnpm --dir web build`.
- Tests: `node --test test/m1-*.test.mjs`, `node --test test/m2-e2e-canvas.test.mjs`, `node --test test/m3-e2e-matrix.test.mjs`, `node --test test/m2-state-space.test.mjs` (tear property test: generated action sequences against UI invariants; replay a failure with the printed `PBT_REPLAY=tpbt2_…` command).
- Browser tests use local Chrome on macOS; set CHROME_PATH elsewhere. They require loopback and filesystem-watch permissions. Do not skip tests to hide sandbox errors.
- `dist/` (including `dist/vendor/`) and `THIRD_PARTY_LICENSES.txt` are committed so a fresh clone runs with no build. Rebuild and commit them with any change under `web/`.
- `skills/qsheet/SKILL.md` is what users' agents read, straight from the main branch. Keep it in step with the CLI and block syntax.
- `scripts/setup.sh` installs pinned build dependencies and rebuilds local engines.
- Keep all browser dependencies bundled locally. No runtime CDNs or frameworks.
- Use cool stone chrome, white/slate sheets, restrained teal selection, neutral preselection, sentence case, miniature kbd keycaps and native accessible controls. No uppercase transforms, decorative badges, or telemetry strips.
- All writes to persistent state must be atomic. Preserve user edits across revisions.
- Do not publish, push, change network mappings, or commit without explicit authorization.

## Decisions made in review after the spec

These replace what SPEC.md says; don't restore the old behavior.

- **One Submit.** `Submit & Next` (`⇧⌘↵`) is gone. After submitting, `Next canvas` takes Submit's place on the same `⌘↵` when another canvas is pending.
- **No Inbox breadcrumb.** The sidebar's qsheet mark and "All canvases" link lead back to the Inbox.
- **Accent is configurable** (`accent` in `config.json`, from the top bar or `qsheet config set accent`). Teal is the default. Suggestions and the reviewer's picks must therefore differ in shape as well as color.
- **Links open in a new tab**, apart from in-page jumps and links whose author set a target.
- **`⌘↵` in an annotation or row note finishes that note**; it never submits the review.
- **`galley:*` fences and `window.galley` still work.** qsheet used to be called Galley; write `qsheet:*` in anything new.
