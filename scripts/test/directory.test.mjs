import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { projectDirectory } from '../export-directory.mjs';
import { buildSqlite, renderDirectory } from '../build-directory.mjs';

const raw = {
  providers: [
    { id: 12, Provider: 'Wombat | Software', Status: { value: 'Active - Extended List' }, HQ: [{ value: 'Sydney' }], Categories: [{ id: 1 }, { id: 2 }], URL: 'https://example.org/a_(b)', 'Reason in Extended List': 'Shipping <tools>.\nAnother line.', Notes: 'private-note' },
    { id: 14, Provider: 'Unannounced', Status: { value: 'Submitted' }, URL: 'https://private.example.org', 'Association Disclosure': 'private-association' },
    { id: 21, Provider: 'Former provider', Status: { value: 'Archived' }, URL: 'https://retired.example.org', 'Public decision reason': 'Product closed.', 'Public evidence URL': 'https://example.org/closure', 'Reviewed on': '2026-12-03' },
  ],
  categories: [{ id: 1, Category: 'Shipping' }, { id: 2, Category: 'Other' }],
  blocks: ['GithubAbout', 'GithubAboutExtended', 'Thank You', 'Contributing', 'LICENSE', 'Internal'].map((Name, index) => ({ Name, id: index + 1, Notes: Name === 'Internal' ? 'private-block' : Name })),
  games: [{ id: 2, Game: 'Marble', Status: { value: 'Active - Game list' }, 'Game Website': 'javascript:alert(1)', 'Game Developer': [{ id: 12 }, { id: 14 }] }],
};

test('only approved public fields, identities and valid links survive export', () => {
  const snapshot = projectDirectory(raw);
  assert.deepEqual(snapshot.games[0].developerIds, [12]);
  assert.equal(snapshot.statusCounts.providers.Submitted, 1);
  assert.doesNotMatch(JSON.stringify(snapshot), /private-|private\.example|retired\.example|javascript:|Unannounced/);
  const pages = renderDirectory(snapshot);
  const extended = pages['EXTENDED.md'];
  assert.equal(extended.split('Wombat \\| Software').length - 1, 2);
  assert.match(extended, /\| Alternative to \| Reason \|/);
  assert.match(extended, /Shipping &lt;tools&gt;\. Another line\./);
  assert.match(extended, /a_%28b%29/);
  assert.match(pages['ARCHIVE.md'], /2026-12-03/);
  assert.match(pages['ARCHIVE.md'], /https:\/\/example.org\/closure/);
});

test('first games export upgrades the provider-only snapshot and keeps its published history', () => {
  const previous = projectDirectory(raw);
  delete previous.games;
  delete previous.statusCounts.games;
  previous.decisions[0].sources.push('https://example.org/second');
  const next = projectDirectory(raw, previous);
  assert.deepEqual(next.providers, previous.providers);
  assert.deepEqual(next.decisions, previous.decisions);
  assert.deepEqual(next.games.map(game => game.title), ['Marble']);
  assert.deepEqual(next.statusCounts.games, { 'Active - Game list': 1 });
  assert.match(renderDirectory(previous)['GAMES.md'], /# Australian games/);
});

test('pending revisions retain prior approval, and archive records need evidence', () => {
  const previous = projectDirectory(raw);
  previous.decisions[0].sources.push('https://example.org/second');
  assert.deepEqual(projectDirectory(raw, previous), previous);
  assert.deepEqual(projectDirectory({ ...raw, providers: [...raw.providers].reverse() }, previous), previous);
  const next = structuredClone(raw);
  next.providers[0].Status.value = 'Submitted';
  next.providers[0].Provider = 'pending new name';
  assert.deepEqual(projectDirectory(next, previous).providers, previous.providers);
  next.providers[0].Status.value = 'Archived';
  assert.throws(() => projectDirectory(next, previous), /public decision/);
  next.providers[0]['Public decision reason'] = 'Service retired.';
  next.providers[0]['Public evidence URL'] = 'https://example.org/retired';
  next.providers[0]['Reviewed on'] = '2026-02-31';
  assert.throws(() => projectDirectory(next, previous), /public decision/);
  next.providers[0]['Reviewed on'] = '2026-12-03';
  assert.equal(projectDirectory(next, previous).decisions[0].from, 'Extended');
  assert.throws(() => projectDirectory({ ...raw, providers: raw.providers.slice(1) }, previous), /disappeared/);
  assert.throws(() => projectDirectory({ ...raw, games: [...raw.games, ...raw.games] }, previous), /duplicate/);
});

test('SQLite is reproducible and relationally complete', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'directory-test-'));
  try {
    const data = projectDirectory(raw);
    for (const name of ['one', 'two']) buildSqlite(data, join(dir, name));
    assert.deepEqual(await readFile(join(dir, 'one')), await readFile(join(dir, 'two')));
    const db = new DatabaseSync(join(dir, 'one'), { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT count(*) AS n FROM providers').get().n, 2);
      assert.equal(db.prepare('SELECT count(*) AS n FROM provider_categories').get().n, 2);
      assert.equal(db.prepare('SELECT count(*) AS n FROM game_developers').get().n, 1);
      assert.equal(db.prepare('SELECT count(*) AS n FROM decision_sources').get().n, 1);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally { db.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
