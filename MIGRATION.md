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

For a local review queue, add `--details` to the comparison. It includes names, source IDs and statuses for unmatched, ambiguous or changed records. The default report prints aggregate counts suitable for CI.

The manual **Compare Airtable and Baserow inventories** GitHub Action runs the aggregate comparison with read-only secrets `AIRTABLE_MIGRATION_READ_TOKEN` and `BASEROW_READ_TOKEN`. A successful run means both services were read successfully. Review the counts and discrepancies before cutover.

### First live comparison · 3 December 2026

| Table | Airtable | Baserow | Reconciliation |
| --- | ---: | ---: | --- |
| Providers | 164 | 152 | 149 unique names match on status, one differs, 12 appear only in Airtable, and two rows on each side have ambiguous identities |
| Games | 59 | 59 | All 59 unique names match on status |

Airtable marks 54 providers Main and 24 Extended. The corresponding Baserow counts are 52 and 19. The committed directory currently has 53 and 16. Avoid replacing the live lists until the individual differences have been reviewed.

## Review and publication

- Link each proposed change to its provider, keep its evidence and record the decision and review date. Keep the last approved revision available while another revision is in review.
- Export the approved public fields and decision history under stable IDs in Git. Keep contributor contact details and private notes inside the editorial workspace.
- Generate Main, Extended, the website and the downloadable SQLite database from the same Git revision. A removal leaves a public dated reason.
- Before switching the live workflows, reconcile both imports, check that the existing list decisions survive the export, and verify an offline build from the Git snapshot.
