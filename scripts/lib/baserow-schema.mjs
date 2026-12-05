import { baserowRequest } from './directory-api.mjs';

// Every Baserow field the export and inbox sync read. A renamed or retyped field would otherwise
// export as blank text or crash halfway through, so each run checks this first.
const text = { types: null };
const list = { types: ['multiple_select', 'link_row', 'lookup'] };
const links = { types: ['link_row'] };
const select = options => ({ types: ['single_select'], options });

export const schema = {
  providers: {
    label: 'Providers', env: 'BASEROW_PROVIDERS_TABLE_ID', defaultId: 1061296,
    fields: {
      Provider: text, URL: text, Description: text, HQ: list, Size: list, Categories: links,
      'Alternative to': text, LinkedIn: text, crunchbase: text, 'Company Type': text, 'Start date': text,
      'Github Issue URL': text, 'Reason in Extended List': text, 'Also / Previously known as': text,
      'Public decision reason': text, 'Reviewed on': text, 'Public evidence URL': text,
      Status: select(['Active - Awesome List', 'Active - Extended List', 'Active - Game Developer List', 'Archived']),
    },
  },
  categories: {
    label: 'Categories', env: 'BASEROW_CATEGORIES_TABLE_ID', defaultId: 1061297,
    fields: { Category: text, Description: text, 'Parent Category': links },
  },
  games: {
    label: 'Games', env: 'BASEROW_GAMES_TABLE_ID', defaultId: 1061298,
    fields: {
      Game: text, 'Game Description': text, 'Game Website': text, 'Steam Link': text,
      Genre: list, Platforms: list, 'Game Developer': links,
      Status: select(['Active - Game list']),
    },
  },
  blocks: {
    label: 'README blocks', env: 'BASEROW_README_TABLE_ID', defaultId: 1061300,
    fields: { Name: text, Notes: text },
  },
  issues: {
    label: 'GitHub Issues', env: 'BASEROW_GITHUB_ISSUES_TABLE_ID', defaultId: 1061299, tokenName: 'BASEROW_ISSUES_TOKEN',
    fields: {
      Number: text, Title: text, Body: text, Link: text, CreatedAt: text, UpdatedAt: text,
      Labels: { types: ['multiple_select'], options: ['Addition', 'Amendment', 'Removal'] },
      State: select(['open', 'closed']), Milestone: select([]), Priority: select([]),
    },
  },
};

export function tableId(key) {
  return process.env[schema[key].env] || schema[key].defaultId;
}

/** List what is wrong with one table's fields. An empty list means the table matches. */
export function schemaProblems(fields, spec) {
  const byName = new Map(fields.map(field => [field.name, field]));
  const problems = [];
  for (const [name, expected] of Object.entries(spec.fields)) {
    const field = byName.get(name);
    if (!field) { problems.push(`${spec.label}: missing field "${name}".`); continue; }
    if (expected.types && !expected.types.includes(field.type)) {
      problems.push(`${spec.label}: "${name}" is ${field.type}, expected ${expected.types.join(' or ')}.`);
      continue;
    }
    const values = new Set((field.select_options ?? []).map(option => option.value.toLowerCase()));
    for (const option of expected.options ?? []) {
      if (!values.has(option.toLowerCase())) problems.push(`${spec.label}: "${name}" has no "${option}" option.`);
    }
  }
  return problems;
}

/** Fetch the fields of the named tables and throw one error listing every mismatch. */
export async function checkSchema(keys, { request = baserowRequest } = {}) {
  const problems = [];
  for (const key of keys) {
    const spec = schema[key];
    const options = spec.tokenName ? { tokenName: spec.tokenName } : undefined;
    const fields = await request(`/api/database/fields/table/${encodeURIComponent(tableId(key))}/`, {}, options);
    problems.push(...schemaProblems(fields, spec));
  }
  if (problems.length) throw new Error(`Baserow schema check failed:\n- ${problems.join('\n- ')}`);
}
