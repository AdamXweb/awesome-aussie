import { parseArgs } from 'node:util';
import { checkSchema, schema } from './lib/baserow-schema.mjs';

// Read-only: lists table fields and changes nothing. The inbox table needs BASEROW_ISSUES_TOKEN,
// so it is skipped with a notice when that credential is not set.
const { values } = parseArgs({ options: { table: { type: 'string', multiple: true } } });
const keys = values.table ?? Object.keys(schema).filter(key => {
  const tokenName = schema[key].tokenName;
  if (tokenName && !process.env[tokenName]) { console.log(`Skipping ${schema[key].label}: set ${tokenName} to check it.`); return false; }
  return true;
});
const unknown = keys.filter(key => !schema[key]);
if (unknown.length) {
  console.error(`Unknown table ${unknown.join(', ')}. Choose from ${Object.keys(schema).join(', ')}.`);
  process.exitCode = 1;
} else {
  checkSchema(keys)
    .then(() => console.log(`Baserow schema matches for ${keys.map(key => schema[key].label).join(', ')}.`))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
