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
    { id: 19, Provider: 'Unreleased studio', Status: { value: 'Active - Game Developer List' } },
    { id: 21, Provider: 'Former provider', Status: { value: 'Archived' }, URL: 'https://retired.example.org', 'Public decision reason': 'Product closed.', 'Public evidence URL': 'https://example.org/closure', 'Reviewed on': '2026-12-03' },
  ],
  categories: [{ id: 1, Category: 'Shipping' }, { id: 2, Category: 'Other' }],
  blocks: ['GithubAbout', 'GithubAboutExtended', 'Thank You', 'Contributing', 'LICENSE', 'Internal'].map((Name, index) => ({ Name, id: index + 1, Notes: Name === 'Internal' ? 'private-block' : Name })),
};

test('only approved public fields, identities and valid links survive export', () => {
  const snapshot = projectDirectory(raw);
  assert.deepEqual(snapshot.providers.map(row => row.id), [12, 21]);
  const oldSnapshot = structuredClone(snapshot);
  oldSnapshot.providers.push({ id: 19, name: 'Unreleased studio', placement: 'Game developer' });
  assert.deepEqual(projectDirectory(raw, oldSnapshot), snapshot);
  assert.equal(snapshot.statusCounts.providers.Submitted, 1);
  assert.doesNotMatch(JSON.stringify(snapshot), /private-|private\.example|retired\.example|javascript:|Unannounced|Unreleased studio/);
  const pages = renderDirectory(snapshot);
  assert.deepEqual(Object.keys(pages).sort(), ['ARCHIVE.md', 'EXTENDED.md', 'README.md']);
  const extended = pages['EXTENDED.md'];
  assert.equal(extended.split('Wombat \\| Software').length - 1, 2);
  assert.match(extended, /\| Alternative to \| Reason \|/);
  assert.match(extended, /Shipping &lt;tools&gt;\. Another line\./);
  assert.match(extended, /a_%28b%29/);
  assert.match(pages['ARCHIVE.md'], /2026-12-03/);
  assert.match(pages['ARCHIVE.md'], /https:\/\/example.org\/closure/);
});

test('all Markdown lists share one accessible wordmark, including rebuilds of earlier snapshots', () => {
  const snapshot = projectDirectory(raw);
  const header = '<p align="center"><a href="https://awesome-aussie.com/"><img src="site-assets/readme-wordmark.svg" width="240" alt="Awesome Aussie directory"></a></p>';
  const current = renderDirectory(snapshot);
  for (const markdown of Object.values(current)) {
    assert.equal(markdown.split('\n')[0], header);
    assert.equal(markdown.split('readme-wordmark.svg').length - 1, 1);
  }
  const banner = '<p align="center"><a href="https://github.com/adamxweb/awesome-aussie"><img src="https://user-images.githubusercontent.com/6800453/186379269-07a5a3d0-7c83-4db6-98cf-ca62d77b6303.png" /></a></p>';
  for (const key of ['GithubAbout', 'GithubAboutExtended']) snapshot.blocks[key] = banner + '\n\n' + snapshot.blocks[key];
  assert.deepEqual(renderDirectory(snapshot), current);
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
  assert.throws(() => projectDirectory({ ...raw, providers: [...raw.providers, ...raw.providers] }, previous), /duplicate/);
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
      assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'game*'").all(), []);
      assert.equal(db.prepare('SELECT count(*) AS n FROM decision_sources').get().n, 1);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally { db.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
