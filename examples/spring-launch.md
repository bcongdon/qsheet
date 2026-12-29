---
title: Getting ready for the spring launch
session: orchard-launch
harness: claude
summary: Fill in the details, check the plan, and approve the edits
tags: [launch]
---
Everything here is waiting on you. Grey answers are suggestions; type over them, or press Enter in one to confirm it.

```qsheet:fields
id: venue
prompt: A few details for the launch dinner
rationale: The restaurant holds the table until tomorrow evening.
required: true
fields:
  - { id: size, label: Party size, type: number, unit: people, default: 14 }
  - { id: date, label: Date, type: date, default: 2027-03-12 }
  - { id: budget, label: Budget per person, type: number, unit: USD }
  - { id: name, label: Name for the table, default: Orchard, optional: true }
  - { id: outdoors, label: Outdoors is fine, type: boolean, description: They have heaters }
  - { id: diets, label: Allergies and diets, placeholder: "For example, two vegetarians", optional: true }
```

```qsheet:steps
id: plan
prompt: My plan for launch day
rationale: Reword, move, remove or add steps. I'll do what is left, in this order.
steps:
  - { id: freeze, text: Freeze the main branch at noon the day before }
  - { id: backup, text: Back up the orders table, description: "About 20 minutes, with no downtime" }
  - { id: flag, text: Turn the new checkout on for 5% of visitors }
  - { id: watch, text: "Watch errors and payments for an hour, then go to everyone" }
  - { id: post, text: Publish the blog post }
```

```qsheet:compare
id: reply
prompt: Which reply should go to people on the waiting list?
rationale: The short one gets to the point. You can edit whichever you pick.
default: short
options:
  - value: short
    label: Short
    text: |
      Hi! The new checkout opens on March 12.

      You'll get your invitation that morning. There is nothing you need to do.
  - value: detailed
    label: Detailed
    description: Answers the two questions people ask most
    text: |
      Hi! The new checkout opens on March 12, and you're near the front of the list.

      Your saved addresses and cards come with you. If you'd rather keep the old checkout for now, you can switch back in Settings until the end of April.
```

```qsheet:diff
id: retries
prompt: Two edits to the payment settings
rationale: I'll apply only what you accept.
default: accept
edits:
  - id: count
    file: config/payments.yaml
    line: 8
    rationale: Five tries can charge a slow card twice.
    before: |
      timeout: 30s
      max_retries: 5
    after: |
      timeout: 30s
      max_retries: 2
  - id: backoff
    file: config/payments.yaml
    line: 14
    before: |
      backoff:
        type: fixed
    after: |
      backoff:
        type: exponential
        limit: 30s
```

```qsheet:table
id: receipts
prompt: What I read from the receipts
rationale: Click a cell to fix it. I wasn't sure about the ones marked with a question mark.
columns:
  - { key: date, label: Date }
  - { key: shop, label: Shop }
  - { key: category, label: Category }
  - { key: total, label: Total, type: number, decimals: 2 }
rows:
  - { id: r1, cells: { date: Jan 4, shop: Corner Hardware, category: Repairs, total: 38.20 } }
  - { id: r2, cells: { date: Jan 6, shop: Blue Door Cafe, category: Meals, total: 71.50 }, unsure: [total] }
  - { id: r3, cells: { date: Jan 9, shop: Northside Prnt, category: Supplies, total: 12 }, unsure: [shop] }
```
