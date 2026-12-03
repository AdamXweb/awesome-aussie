# Curating and publishing Awesome Aussie

Curators review records in Baserow. The public directory lives in `data/directory.json` on GitHub. Each export opens a pull request, so readers can see a placement change, its reason and its evidence before it reaches the website. A Git clone contains everything needed to build the published lists and query them in SQLite.

## Build a copy

Use Node 22.13 or later. The build uses Node's built-in SQLite module.

```sh
node scripts/build-directory.mjs
sqlite3 dist/awesome-aussie.sqlite '.tables'
```

The build produces `README.md`, `EXTENDED.md`, `GAMES.md`, `ARCHIVE.md` and `dist/awesome-aussie.sqlite`. The PR workflow rebuilds the four Markdown files and attaches the database as an artifact.

## Curator workflow

1. Review the submission in the [Awesome Aussies table](https://baserow.io/database/484933/table/1061296). Keep a pending submission or an unverified recommendation in the editorial workspace. Use the [contribution guidelines](.github/CONTRIBUTING.md) to choose a placement.
2. Set the public fields on the existing record. For a provider placement change, enter **Public decision reason**, **Public evidence URL** and **Reviewed on**. Pick **Archived** for a confirmed exit and keep the row so its history survives. Preserve old names in **Also / Previously known as**.
3. Run **Rebuild awesome aussie README.md** on `main` or wait for its daily export. It updates a review PR. Check the JSON and generated lists, then merge when the changes are ready.
4. The website workflow copies just the public files to the existing `gh-pages` branch and requests a Pages build. The site shell, custom domain and assets stay on that branch. The site serves a SQLite download at `/awesome-aussie.sqlite`.

The exporter copies fields from approved providers, approved games and the public categories and README blocks. It also exports aggregate status counts. Source provenance, contributor disclosures, issue bodies and private Notes stay in Baserow. For an archive, Git keeps the public decision and evidence without linking the retired product domain.

## Integration credentials

| Integration | GitHub Actions credential | Access needed |
| --- | --- | --- |
| Publish a directory review PR | `BASEROW_READ_TOKEN` | Read Awesome Aussies, Categories, Awesome Aussie - Games and README |
| Sync GitHub submissions into the inbox | `BASEROW_ISSUES_TOKEN` | Read, create and update in the Github Issues table |
| Optional one-off Airtable comparison | `AIRTABLE_MIGRATION_READ_TOKEN` and `BASEROW_READ_TOKEN` | Read source providers and games, and the corresponding imported tables |

For a local export, supply the read-only database token as `BASEROW_API_TOKEN`, run `node scripts/export-directory.mjs`, then run the offline build. Keep database tokens out of Git.

The submission workflow was disabled on GitHub before the migration. Once the new workflow is on the default branch and the inbox token is configured, enable **Sync GitHub submissions to Baserow** in Actions. For scheduled directory PRs, GitHub Actions also needs permission to create pull requests. Either workflow can be run manually from the default branch.

## Import verified on 4 December 2026

| Table | Airtable rows | Baserow rows |
| --- | ---: | ---: |
| Awesome Aussies | 164 | 164 |
| Categories | 54 | 54 |
| Awesome Aussie - Games | 59 | 59 |
| Github Issues | 3 | 3 |
| README | 6 | 6 |

The readback matched all 286 Airtable records to distinct Baserow rows. It covered 2,570 populated source cells, including forward and reverse links and three reconstructed category/developer lookups. Each row carries its original **Airtable record ID** and private **Airtable provenance**. The provenance retains source creation times, source formula timestamps and values superseded during review. Baserow maintains its own system timestamps.

- The earlier import lacked 12 providers. The backfill added their original values and 14 category memberships. Snapforms recovered its Main status, size and Crunchbase URL. The two providers named Deputy have distinct websites and distinct source IDs.
- Seventeen matched providers retain the approved **Archived** status, dated public reasons and evidence. Their earlier statuses are preserved. The remaining live placements comprise 51 Main, 20 Extended and five game developers. The games table has one approved title.
- Three README blocks preserve newer Baserow content about submissions and publication. Their introductions explain the Main and Extended criteria, and their category and contribution links point to the current destinations. The original Airtable wording is in each block's provenance.
- Factory AI's source LinkedIn cell contained prose. Its original value is preserved privately and its public URL awaits editorial review. The source Assignee column was empty across all providers.

### Repeat the read-only inventory

With `AIRTABLE_PAT` scoped to `data.records:read` on this base and `BASEROW_API_TOKEN` set to a read-only Baserow database token, run the inventory command below.

```sh
node scripts/migration-inventory.mjs --compare
```

The inventory covers providers and games. It matches preserved IDs and reports evidenced archives separately from unexplained changes. Use `--details` locally for row identifiers. Omit `--compare` for source counts alone.

To recover a published version, check out its Git revision and rebuild offline. To correct the live lists, restore the intended values in Baserow and review the next export PR. Airtable can be retained as the historical source during cutover.
