import { airtableRows, baserowRows } from './lib/directory-api.mjs';
import { reconcile, status } from './lib/migration-inventory.mjs';

const tables = [
  { name: 'Providers', key: 'Provider', airtable: 'tblYbuZoILuVA0X3L', baserow: process.env.BASEROW_PROVIDERS_TABLE_ID || '1061296' },
  { name: 'Games', key: 'Game', airtable: 'tblnFitvoWBdRGV5D', baserow: process.env.BASEROW_GAMES_TABLE_ID || '1061298' },
];
const compare = process.argv.includes('--compare');
const details = process.argv.includes('--details');
if (details && !compare) throw new Error('--details requires --compare.');

function summarize(rows) {
  const counts = new Map();
  for (const row of rows) counts.set(status(row), (counts.get(status(row)) || 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

try {
  for (const table of tables) {
    const source = await airtableRows(process.env.AIRTABLE_BASE_ID || 'app0Ox7pXdrBUIn23', table.airtable, [table.key, 'Status']);
    const report = { table: table.name, airtableRows: source.length, airtableStatuses: summarize(source) };
    if (compare) {
      const imported = await baserowRows(table.baserow);
      report.baserowRows = imported.length;
      report.baserowStatuses = summarize(imported);
      report.nameAndStatusComparison = reconcile(source, imported, table.key, details);
    }
    console.log(JSON.stringify(report, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
