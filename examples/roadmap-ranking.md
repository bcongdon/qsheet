---
title: What to build next quarter
session: orchard-planning
harness: claude
summary: Put five projects in order of priority
tags: [planning]
---
Five projects fit the brief, and there is room for about three of them. Work starts at the top of the list and stops when the quarter ends.

```qsheet:rank
id: projects
prompt: Which projects matter most?
rationale: Ordered by how many customers asked, then by how soon each could ship.
default: [offline, import, search, roles, themes]
items:
  - { id: import, label: Spreadsheet import, description: "Asked for by 31 customers. About three weeks." }
  - { id: offline, label: Offline mode, description: "Asked for by 48 customers. About five weeks." }
  - { id: roles, label: Custom roles, description: "Two large customers need it before they renew." }
  - { id: search, label: Faster search }
  - { id: themes, label: Dark theme }
```

There is no suggestion for this one, because the notes from the interviews disagree.

```qsheet:rank
id: audiences
prompt: Whose feedback should count most while we build?
required: true
items:
  - { id: new, label: People in their first month }
  - { id: daily, label: Daily users }
  - { id: admins, label: Administrators }
```
