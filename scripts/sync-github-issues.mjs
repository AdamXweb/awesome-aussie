import { pathToFileURL } from 'node:url';
import { baserowRequest, baserowRows } from './lib/directory-api.mjs';
import { schema, schemaProblems } from './lib/baserow-schema.mjs';

const repository = process.env.GITHUB_REPOSITORY || 'AdamXweb/awesome-aussie';
const table = encodeURIComponent(process.env.BASEROW_GITHUB_ISSUES_TABLE_ID || '1061299');
const auth = { tokenName: 'BASEROW_ISSUES_TOKEN' };

async function submittedIssues() {
  const issues = new Map();
  const labels = new Set(['addition', 'amendment', 'removal']);
  for (let page = 1; ; page++) {
    const url = new URL(`https://api.github.com/repos/${repository}/issues`);
    url.search = new URLSearchParams({ state: 'all', sort: 'created', direction: 'asc', per_page: 100, page });
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`GitHub issues returned HTTP ${response.status}.`);
    const batch = await response.json();
    for (const issue of batch) {
      if (!issue.pull_request && issue.labels.some(label => labels.has(label.name.toLowerCase()))) issues.set(issue.number, issue);
    }
    if (batch.length < 100) return [...issues.values()];
  }
}

function payloadFor(issue, fields) {
  function option(name, value) {
    const field = fields.find(field => field.name === name);
    if (!field) throw new Error(`Missing Baserow field ${name}.`);
    return field.select_options?.find(item => item.value.toLowerCase() === value?.toLowerCase())?.id ?? null;
  }
  const labels = issue.labels.map(item => item.name);
  const state = option('State', issue.state);
  if (!state) throw new Error(`Baserow needs a State option for ${issue.state}.`);
  const payload = {
    Number: issue.number, Title: issue.title, Body: issue.body ?? '', Link: issue.html_url,
    Labels: labels.map(label => option('Labels', label)).filter(Boolean).sort((a, b) => a - b),
    CreatedAt: issue.created_at.slice(0, 10), UpdatedAt: issue.updated_at.slice(0, 10), State: state,
  };
  const milestone = option('Milestone', issue.milestone?.title);
  if (!issue.milestone || milestone) payload.Milestone = milestone;
  const priority = option('Priority', labels.find(label => /^P[0-4]$/i.test(label)));
  if (priority) payload.Priority = priority;
  return payload;
}

export async function syncIssues() {
  if (!process.env.GITHUB_TOKEN || !process.env.BASEROW_ISSUES_TOKEN) throw new Error('Set GITHUB_TOKEN and BASEROW_ISSUES_TOKEN for inbox sync.');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid GitHub repository.');
  const issues = await submittedIssues();
  if (!issues.length) { console.log('No directory submission issues.'); return; }
  const [fields, rows] = await Promise.all([baserowRequest(`/api/database/fields/table/${table}/`, {}, auth), baserowRows(table, auth)]);
  const problems = schemaProblems(fields, schema.issues);
  if (problems.length) throw new Error(`Baserow schema check failed:\n- ${problems.join('\n- ')}`);
  const existing = new Map();
  for (const row of rows) {
    const key = Number(row.Number);
    if (!Number.isSafeInteger(key) || key < 1) continue;
    if (existing.has(key)) throw new Error(`Duplicate issue #${key} in Baserow inbox.`);
    existing.set(key, row);
  }
  let created = 0;
  let updated = 0;
  for (const issue of issues) {
    const prior = existing.get(issue.number);
    if (prior?.Link && prior.Link.toLowerCase() !== issue.html_url.toLowerCase()) throw new Error(`Different repository for inbox issue #${issue.number}.`);
    const fieldsToWrite = payloadFor(issue, fields);
    if (prior) {
      const normalized = { ...prior, Number: Number(prior.Number), Labels: prior.Labels.map(x => x.id).sort((a, b) => a - b),
        Milestone: prior.Milestone?.id ?? null, State: prior.State?.id ?? null, Priority: prior.Priority?.id ?? null };
      for (const key of Object.keys(fieldsToWrite)) if (JSON.stringify(normalized[key]) === JSON.stringify(fieldsToWrite[key])) delete fieldsToWrite[key];
      if (!Object.keys(fieldsToWrite).length) continue;
    }
    const prefix = `/api/database/rows/table/${table}/`;
    await baserowRequest(prior ? `${prefix}${prior.id}/` : prefix, { user_field_names: 'true' },
      { ...auth, method: prior ? 'PATCH' : 'POST', body: fieldsToWrite });
    if (prior) updated++;
    else created++;
  }
  console.log(`Synced GitHub submission issues: ${created} created, ${updated} updated.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncIssues().catch(error => { console.error(error.message); process.exitCode = 1; });
}
