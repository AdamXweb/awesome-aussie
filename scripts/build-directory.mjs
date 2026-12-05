import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { publicUrl } from './export-directory.mjs';

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byName = (a, b) => compare(a.name.toLowerCase(), b.name.toLowerCase()) || a.id - b.id;

function cell(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_\[\]~!|]/g, char => '\\' + char);
}
function link(label, value) {
  const url = publicUrl(value);
  return url ? `[${cell(label)}](${url.replace(/[()|\\]/g, char => encodeURIComponent(char).replace('(', '%28').replace(')', '%29'))})` : cell(label);
}
function table(headings, rows) {
  return [headings, headings.map(() => '---'), ...rows].map(row => '| ' + row.join(' | ') + ' |').join('\n');
}
const lists = "[Main](README.md) · [Extended](EXTENDED.md) · [Games](GAMES.md) · [Archive](ARCHIVE.md) · [Suggest a change](https://baserow.io/form/KnP1HUmlqO4Lt5Gz7ZOeqdtOi1Ke3wEaWBBFKGoz_JE) · [Directory data](data/directory.json ':ignore') · [SQLite download](https://awesome-aussie.com/awesome-aussie.sqlite)";

function providerPage(data, placement) {
  const extended = placement === 'Extended';
  const blocks = data.blocks;
  const sections = [...data.categories, { id: 0, name: 'Uncategorized' }].sort(byName).map(category => ({
    ...category,
    rows: data.providers.filter(row => row.placement === placement && (row.categoryIds.length ? row.categoryIds : [0]).includes(category.id)).sort(byName),
  })).filter(section => section.rows.length);
  const toc = sections.map(section => `- [${cell(section.name)}](#category-${section.id})`).join('\n');
  const headings = ['Provider', 'Description', 'HQ', 'Alternative to'];
  if (extended) headings.push('Reason');
  const parts = [blocks[extended ? 'GithubAboutExtended' : 'GithubAbout'], lists, '### Categories', toc];
  for (const category of sections) {
    const rows = category.rows.map(row => {
      const cells = [link(row.name, row.url), cell(row.description), cell(row.headquarters.join(', ')), cell(row.alternativeTo)];
      if (extended) cells.push(cell(row.extendedReason));
      return cells;
    });
    parts.push(`<a id="category-${category.id}"></a>\n\n## ${cell(category.name)}`, table(headings, rows));
  }
  for (const name of ['Contributing', 'Thank You', 'LICENSE']) parts.push(`### ${name}`, blocks[name]);
  return parts.join('\n\n') + '\n';
}

export function renderDirectory(data) {
  if (data.version !== 1) throw new Error('Unsupported snapshot version.');
  const providers = new Map(data.providers.map(row => [row.id, row]));
  const gameRows = [...(data.games ?? [])].sort((a, b) => compare(a.title.toLowerCase(), b.title.toLowerCase()) || a.id - b.id).map(game => [
    link(game.title, game.url || game.steamUrl), cell(game.description), cell(game.developerIds.map(id => providers.get(id).name).join(', ')),
    cell(game.platforms.join(', ')), cell(game.genres.join(', ')), game.steamUrl ? link('Steam', game.steamUrl) : '',
  ]);
  const developerRows = data.providers.filter(row => row.placement === 'Game developer').sort(byName)
    .map(row => [link(row.name, row.url), cell(row.description), cell(row.headquarters.join(', '))]);
  const archiveRows = data.providers.filter(row => row.placement === 'Archive').sort(byName).map(row => {
    const decision = data.decisions.filter(item => item.providerId === row.id).at(-1);
    if (!decision || decision.to !== 'Archive') throw new Error(`Missing archive decision for provider ${row.id}.`);
    return [cell(row.name), cell(decision.date), cell(decision.reason), decision.sources.map((url, i) => link(`Source ${i + 1}`, url)).join(', ')];
  });
  return {
    'README.md': providerPage(data, 'Main'), 'EXTENDED.md': providerPage(data, 'Extended'),
    'GAMES.md': ['# Australian games', lists, '## Games', table(['Title', 'Description', 'Developer', 'Platforms', 'Genre', 'Store'], gameRows),
      '## Game developers', '[Browse game developers on Baserow](https://baserow.io/public/grid/V0jpD5uZjI9OB-zm3uqGqqT1lJ-SXupSEp-RM5kWKXI)',
      table(['Developer', 'Description', 'HQ'], developerRows)].join('\n\n') + '\n',
    'ARCHIVE.md': ['# Archived providers', lists,
      '[Browse the live archive on Baserow](https://baserow.io/public/grid/IBmXi0-YDWBW5OJy4rPkuuR-qNXiEX-Basy9PBmHEdI)',
      table(['Provider', 'Reviewed on', 'Decision', 'Evidence'], archiveRows)].join('\n\n') + '\n',
  };
}

export function buildSqlite(data, path) {
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA user_version = 1;
      BEGIN;
      CREATE TABLE providers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, placement TEXT NOT NULL, previous_names TEXT, url TEXT, description TEXT,
        alternative_to TEXT, linkedin TEXT, crunchbase TEXT, company_type TEXT, start_date TEXT, issue_url TEXT, extended_reason TEXT);
      CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT);
      CREATE TABLE category_parents (category_id INTEGER REFERENCES categories, parent_id INTEGER REFERENCES categories, PRIMARY KEY (category_id,parent_id));
      CREATE TABLE provider_categories (provider_id INTEGER REFERENCES providers, category_id INTEGER REFERENCES categories, PRIMARY KEY (provider_id,category_id));
      CREATE TABLE provider_headquarters (provider_id INTEGER REFERENCES providers, location TEXT, PRIMARY KEY (provider_id,location));
      CREATE TABLE provider_sizes (provider_id INTEGER REFERENCES providers, size TEXT, PRIMARY KEY (provider_id,size));
      CREATE TABLE games (id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, url TEXT, steam_url TEXT);
      CREATE TABLE game_developers (game_id INTEGER REFERENCES games, provider_id INTEGER REFERENCES providers, PRIMARY KEY (game_id,provider_id));
      CREATE TABLE game_genres (game_id INTEGER REFERENCES games, genre TEXT, PRIMARY KEY (game_id,genre));
      CREATE TABLE game_platforms (game_id INTEGER REFERENCES games, platform TEXT, PRIMARY KEY (game_id,platform));
      CREATE TABLE decisions (id INTEGER PRIMARY KEY, provider_id INTEGER REFERENCES providers, reviewed_on TEXT NOT NULL, previous_placement TEXT, placement TEXT NOT NULL, reason TEXT NOT NULL);
      CREATE TABLE decision_sources (decision_id INTEGER REFERENCES decisions, url TEXT, PRIMARY KEY (decision_id,url));
      CREATE TABLE status_counts (collection TEXT, status TEXT, count INTEGER NOT NULL, PRIMARY KEY (collection,status));
      CREATE TABLE readme_blocks (name TEXT PRIMARY KEY, markdown TEXT NOT NULL);
    `);
    const statements = new Map();
    function insert(table, ...fields) {
      if (!statements.has(table)) statements.set(table, db.prepare(`INSERT INTO ${table} VALUES (${fields.map(() => '?').join(',')})`));
      return statements.get(table).run(...fields.map(value => value === '' || value === undefined ? null : value));
    }
    for (const row of data.categories) insert('categories', row.id, row.name, row.description);
    for (const row of data.categories) for (const parent of row.parentIds) insert('category_parents', row.id, parent);
    for (const p of data.providers) {
      insert('providers', p.id, p.name, p.placement, p.previousNames, p.url, p.description, p.alternativeTo, p.linkedIn, p.crunchbase, p.companyType, p.startDate, p.issueUrl, p.extendedReason);
      for (const category of p.categoryIds ?? []) insert('provider_categories', p.id, category);
      for (const location of p.headquarters ?? []) insert('provider_headquarters', p.id, location);
      for (const size of p.size ?? []) insert('provider_sizes', p.id, size);
    }
    for (const g of data.games ?? []) {
      insert('games', g.id, g.title, g.description, g.url, g.steamUrl);
      for (const developer of g.developerIds) insert('game_developers', g.id, developer);
      for (const genre of g.genres) insert('game_genres', g.id, genre);
      for (const platform of g.platforms) insert('game_platforms', g.id, platform);
    }
    for (const decision of data.decisions) {
      const { lastInsertRowid } = insert('decisions', null, decision.providerId, decision.date, decision.from, decision.to, decision.reason);
      for (const url of decision.sources) insert('decision_sources', lastInsertRowid, url);
    }
    for (const [key, counts] of Object.entries(data.statusCounts)) {
      for (const [status, count] of Object.entries(counts)) insert('status_counts', key, status, count);
    }
    for (const [name, markdown] of Object.entries(data.blocks)) insert('readme_blocks', name, markdown);
    db.exec('COMMIT');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('SQLite integrity check failed.');
  } finally { db.close(); }
}

async function main() {
  const { values } = parseArgs({ options: { input: { type: 'string', default: 'data/directory.json' }, 'out-dir': { type: 'string', default: '.' } } });
  const data = JSON.parse(await readFile(values.input, 'utf8'));
  const pages = renderDirectory(data);
  const directory = values['out-dir'];
  const dist = join(directory, 'dist');
  await mkdir(dist, { recursive: true });
  const path = join(dist, 'awesome-aussie.sqlite');
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    buildSqlite(data, temporary);
    await rename(temporary, path);
  } finally { await rm(temporary, { force: true }); }
  for (const [name, markdown] of Object.entries(pages)) await writeFile(join(directory, name), markdown);
  console.log('Built the four directory pages and dist/awesome-aussie.sqlite.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
