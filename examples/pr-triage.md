---
title: PR Triage & Release Notes
session: api-gateway
harness: claude
summary: Triage five PRs and edit the release update
---
> [!WARNING]
> Two PRs touch auth middleware. Staging deploy is frozen until #418 lands or is deferred.

## Architecture context

Requests pass through the edge proxy, auth middleware, and rate limiter before reaching the upstream service. The latency budget is 12 ms.

```qsheet:triage
id: pr_triage
title: PR triage
columns:
  - { key: pr, label: PR, type: markdown }
  - { key: summary, label: Summary }
  - { key: author, label: Author }
actions:
  - { value: approve, label: Approve, key: a }
  - { value: comment, label: Comment, key: c }
  - { value: defer, label: Defer, key: d }
  - { value: close, label: Close, key: x }
rows:
  - id: pr-418
    cells: { pr: '#418', summary: Rotate session signing keys on SIGHUP, author: '@maya · CI pass' }
    default: approve
    rationale: Unit and integration tests pass. Rotation is scoped to AuthService.
  - id: pr-421
    cells: { pr: '#421', summary: Retry 502s on idempotent GETs, author: '@devon · CI pass' }
    default: comment
    rationale: Confirm max_retries=2 before approving.
  - id: pr-424
    cells: { pr: '#424', summary: Drop legacy v1 token fallback, author: '@priya · 1 check failed' }
    default: defer
  - id: pr-427
    cells: { pr: '#427', summary: Add structured audit fields to webhook log, author: '@sam · CI pass' }
    default: approve
  - id: pr-429
    cells: { pr: '#429', summary: Bump OpenTelemetry collector, author: '@renovate · CI pass' }
    default: defer
```

```qsheet:choice
id: release_timing
prompt: Release cut timing
default: tonight
options:
  - { value: tonight, label: Ship tonight after the key rotation merges }
  - { value: tuesday, label: Hold until Tuesday 10:00 PT }
  - { value: canary, label: Cut canary-only (10% traffic) }
allow_other: true
```

```qsheet:draft
id: slack_update
label: Slack release update
format: markdown
---
Cutting **v2.14.0** tonight once the key rotation merges. Holding the legacy v1 token removal until next week after staging verification.
```
