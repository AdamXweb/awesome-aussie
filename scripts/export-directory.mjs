import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { baserowRows } from './lib/directory-api.mjs';
import { checkSchema } from './lib/baserow-schema.mjs';

const tables = { providers: 1061296, categories: 1061297, games: 1061298, blocks: 1061300 };
const placements = new Map([
  ['Active - Awesome List', 'Main'], ['Active - Extended List', 'Extended'],
  ['Active - Game Developer List', 'Game developer'], ['Archived', 'Archive'],
]);
const blockNames = ['GithubAbout', 'GithubAboutExtended', 'Contributing', 'Thank You', 'LICENSE'];
const string = value => typeof value === 'string' ? value.trim() : '';
const choice = value => string(value?.value ?? value);
const choices = values => (values ?? []).map(choice).filter(Boolean).sort();
const ids = values => [...new Set((values ?? []).map(item => item.id))].sort((a, b) => a - b);
const byId = (a, b) => a.id - b.id;

export function publicUrl(input) {
  if (typeof input !== 'string' || !/^https?:\/\//i.test(input.trim())) return '';
  try {
    const url = new URL(input.trim());
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function statusCounts(rows) {
  const counts = new Map();
  for (const row of rows) {
    if (!Object.hasOwn(row, 'Status')) throw new Error('Missing Baserow Status field.');
    const name = choice(row.Status) || '(blank)';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

function completeRows(rows, previousRows, table) {
  if (!Array.isArray(rows) || !rows.length) throw new Error(`Missing or empty ${table} export.`);
  const keys = new Set(rows.map(row => row.id));
  if (keys.size !== rows.length || [...keys].some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error(`Invalid or duplicate IDs in ${table}.`);
  }
  for (const row of previousRows ?? []) {
    if (!keys.has(row.id)) throw new Error(`Previously published ${table} row ${row.id} disappeared. Restore it and record its review decision.`);
  }
}

function decisionFor(row, placement, previous, history) {
  const reason = string(row['Public decision reason']);
  const date = string(row['Reviewed on']);
  const source = publicUrl(row['Public evidence URL']);
  const last = history.at(-1);
  const changed = previous && placement !== previous.placement;
  if (!changed && placement !== 'Archive' && !reason && !date && !source) return;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  if (!reason || !validDate || !source) {
    throw new Error(`Provider ${row.id}: a public decision needs a reason, review date and HTTP(S) evidence.`);
  }
  if (last?.date === date && last.to === placement && last.reason === reason && last.sources.includes(source)) return;
  if (last && date < last.date) throw new Error(`Provider ${row.id}: review predates published history.`);
  if (changed && last?.date === date && last.reason === reason && last.sources.includes(source)) {
    throw new Error(`Provider ${row.id}: update the public decision when changing placement.`);
  }
  history.push({ providerId: row.id, date, from: previous?.placement ?? null, to: placement, reason, sources: [source] });
}

function projectProvider(row, placement) {
  const name = string(row.Provider);
  if (!name) throw new Error(`Missing name on published provider ${row.id}.`);
  const identity = { id: row.id, name, placement, previousNames: string(row['Also / Previously known as']) };
  // A retired domain can change hands. Only the evidence remains linked for archives.
  if (placement === 'Archive') return identity;
  return {
    ...identity, url: publicUrl(row.URL), description: string(row.Description), headquarters: choices(row.HQ),
    size: choices(row.Size), categoryIds: ids(row.Categories), alternativeTo: string(row['Alternative to']),
    linkedIn: publicUrl(row.LinkedIn), crunchbase: publicUrl(row.crunchbase), companyType: choice(row['Company Type']),
    startDate: string(row['Start date']), issueUrl: publicUrl(row['Github Issue URL']),
    extendedReason: placement === 'Extended' ? string(row['Reason in Extended List']) : '',
  };
}

export function projectDirectory(raw, previous) {
  if (previous && previous.version !== 1) throw new Error('Unsupported previous directory version.');
  for (const key of Object.keys(tables)) completeRows(raw[key], previous?.[key] instanceof Array ? previous[key] : [], key);
  const blocks = {};
  for (const name of blockNames) {
    const found = raw.blocks.filter(row => row.Name === name);
    if (found.length !== 1 || !string(found[0].Notes)) throw new Error(`Missing or duplicate README block: ${name}.`);
    blocks[name] = string(found[0].Notes);
  }
  const categories = raw.categories.map(row => ({ id: row.id, name: string(row.Category), description: string(row.Description), parentIds: ids(row['Parent Category']) })).sort(byId);
  const categoryIds = new Set(categories.map(row => row.id));
  if (categories.some(row => !row.name || row.parentIds.some(id => !categoryIds.has(id)))) throw new Error('Invalid category or parent.');
  const previousProviders = new Map(previous?.providers.map(item => [item.id, item]));
  const decisions = [];
  const providers = [];
  for (const row of [...raw.providers].sort(byId)) {
    const prior = previousProviders.get(row.id);
    const history = previous?.decisions.filter(item => item.providerId === row.id) ?? [];
    const placement = placements.get(choice(row.Status));
    if (placement) {
      decisionFor(row, placement, prior, history);
      providers.push(projectProvider(row, placement));
    } else if (prior) {
      // An unapproved revision cannot withdraw the last published record.
      providers.push(prior);
    }
    decisions.push(...history);
  }
  if (providers.some(row => row.categoryIds?.some(id => !categoryIds.has(id)))) throw new Error('Published provider has an unknown category.');
  const publicProviders = new Set(providers.map(row => row.id));
  const previousGames = new Map(previous?.games?.map(item => [item.id, item]));
  const games = [];
  for (const row of [...raw.games].sort(byId)) {
    if (choice(row.Status) === 'Active - Game list') {
      if (!string(row.Game)) throw new Error(`Missing title on approved game ${row.id}.`);
      games.push({
        id: row.id, title: string(row.Game), description: string(row['Game Description']),
        url: publicUrl(row['Game Website']), steamUrl: publicUrl(row['Steam Link']),
        genres: choices(row.Genre), platforms: choices(row.Platforms),
        developerIds: ids(row['Game Developer']).filter(id => publicProviders.has(id)),
      });
    } else if (previousGames.has(row.id) && !['Archived', 'Rejected'].includes(choice(row.Status))) {
      games.push(previousGames.get(row.id));
    }
  }
  return { version: 1, statusCounts: { providers: statusCounts(raw.providers), games: statusCounts(raw.games) }, blocks, categories, providers, games, decisions };
}

async function main() {
  const { values } = parseArgs({ options: { input: { type: 'string' }, output: { type: 'string', default: 'data/directory.json' } } });
  let raw;
  if (values.input) raw = JSON.parse(await readFile(values.input, 'utf8'));
  else {
    await checkSchema(Object.keys(tables));
    const entries = await Promise.all(Object.entries(tables).map(async ([key, defaultId]) => {
      const envKey = key === 'blocks' ? 'README' : key.toUpperCase();
      return [key, await baserowRows(process.env[`BASEROW_${envKey}_TABLE_ID`] || defaultId)];
    }));
    raw = Object.fromEntries(entries);
  }
  let previous;
  try { previous = JSON.parse(await readFile(values.output, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const snapshot = projectDirectory(raw, previous);
  await mkdir(dirname(values.output), { recursive: true });
  const temp = `${values.output}.${process.pid}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
    await rename(temp, values.output);
  } finally { await rm(temp, { force: true }); }
  console.log(`Exported ${snapshot.providers.length} approved providers, ${snapshot.games.length} games and ${snapshot.decisions.length} public decisions.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
