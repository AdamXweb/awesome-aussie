# Baserow migration

Baserow will hold the editable directory. Git will hold approved public records and their decision history. A clone should build the lists, static website and SQLite download using only the committed records.

## Inventory the existing import

The `baserow` branch documents an earlier native Airtable import with separate provider and game tables. Compare those tables before importing again. With Node 22 or later, set `AIRTABLE_PAT` to a token scoped to this base with `data.records:read`, then run:

```sh
node scripts/migration-inventory.mjs
```

To compare with the imported tables, also set `BASEROW_API_TOKEN` to a read-only database token and run:

```sh
node scripts/migration-inventory.mjs --compare
```

The commands paginate the full tables and print counts, including blank statuses. A unique name and matching status identify candidates for reconciliation. Renames, duplicate names, record relationships and field-level differences still need checking. Neither command edits a database. The default table IDs match the documented Awesome Aussie imports. Override the destination using `BASEROW_PROVIDERS_TABLE_ID` and `BASEROW_GAMES_TABLE_ID` when testing another copy.

## Review and publication

- Link each proposed change to its provider, keep its evidence and record the decision and review date. Keep the last approved revision available while another revision is in review.
- Export the approved public fields and decision history under stable IDs in Git. Keep contributor contact details and private notes inside the editorial workspace.
- Generate Main, Extended, the website and the downloadable SQLite database from the same Git revision. A removal leaves a public dated reason.
- Before switching the live workflows, reconcile both imports, check that the existing list decisions survive the export, and verify an offline build from the Git snapshot.
