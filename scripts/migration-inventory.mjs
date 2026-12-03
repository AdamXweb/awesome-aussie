import { airtableRows, baserowRows } from './lib/directory-api.mjs';

const tables = [
  { name: 'Providers', key: 'Provider', airtable: 'tblYbuZoILuVA0X3L', baserow: process.env.BASEROW_PROVIDERS_TABLE_ID || '1061296' },
  { name: 'Games', key: 'Game', airtable: 'tblnFitvoWBdRGV5D', baserow: process.env.BASEROW_GAMES_TABLE_ID || '1061298' },
];
const compare = process.argv.includes('--compare');
const details = process.argv.includes('--details');
if (details && !compare) throw new Error('--details requires --compare.');

function status(row) {
  return (row.Status?.value ?? row.Status) || '(blank)';
}

function summarize(rows) {
  const counts = new Map();
  for (const row of rows) counts.set(status(row), (counts.get(status(row)) || 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

function byIdentity(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const name = String(row[key] ?? '').normalize('NFC').trim().toLowerCase();
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  return groups;
}

function reconcile(source, imported, key) {
  // The native Baserow import can omit Airtable record IDs. Name matches are
  // provisional; report duplicates for human review rather than choosing a row.
  const a = byIdentity(source, key);
  const b = byIdentity(imported, key);
  const counts = { matchingNameAndStatus: 0, changedStatus: 0, airtableOnly: 0, baserowOnly: 0, ambiguousAirtableRows: 0, ambiguousBaserowRows: 0 };
  const differences = [];
  for (const name of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const left = a.get(name) ?? [];
    const right = b.get(name) ?? [];
    let difference;
    if (!name || left.length > 1 || right.length > 1) {
      counts.ambiguousAirtableRows += left.length;
      counts.ambiguousBaserowRows += right.length;
      difference = 'ambiguous identity';
    } else if (!left.length) {
      counts.baserowOnly++;
      difference = 'only in Baserow';
    } else if (!right.length) {
      counts.airtableOnly++;
      difference = 'only in Airtable';
    } else if (status(left[0]) !== status(right[0])) {
      counts.changedStatus++;
      difference = 'different status';
    } else {
      counts.matchingNameAndStatus++;
    }
    if (difference && details) {
      const identify = row => ({ id: row.id, name: row[key] ?? '', status: status(row) });
      differences.push({ difference, airtable: left.map(identify), baserow: right.map(identify) });
    }
  }
  return details ? { ...counts, differences } : counts;
}

try {
  for (const table of tables) {
    const source = await airtableRows(process.env.AIRTABLE_BASE_ID || 'app0Ox7pXdrBUIn23', table.airtable, [table.key, 'Status']);
    const report = { table: table.name, airtableRows: source.length, airtableStatuses: summarize(source) };
    if (compare) {
      const imported = await baserowRows(table.baserow);
      report.baserowRows = imported.length;
      report.baserowStatuses = summarize(imported);
      report.nameAndStatusComparison = reconcile(source, imported, table.key);
    }
    console.log(JSON.stringify(report, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
