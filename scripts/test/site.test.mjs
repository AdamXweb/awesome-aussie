import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderSite } from '../build-site.mjs';

const snapshot = JSON.parse(await readFile(new URL('../../data/directory.json', import.meta.url), 'utf8'));
const pages = renderSite(snapshot);

test('each software list is fully rendered with stable, unique anchors and row headers', () => {
  for (const [placement, name] of [['Main', 'index.html'], ['Extended', 'EXTENDED.html'], ['Archive', 'ARCHIVE.html']]) {
    const html = pages[name];
    const providers = snapshot.providers.filter(p => p.placement === placement);
    const anchors = [...html.matchAll(/\bid="provider-(\d+)"/g)].map(m => Number(m[1]));
    assert.deepEqual(anchors.sort((a, b) => a - b), providers.map(p => p.id).sort((a, b) => a - b));
    assert.ok(html.includes(`data-total="${providers.length}"`));
    for (const id of new Set(providers.flatMap(p => p.categoryIds || []))) {
      assert.ok(html.includes(`href="#category-${id}"`));
      assert.ok(html.includes(`id="category-${id}"`));
    }
    const records = [...html.matchAll(/<tbody data-entry="(\d+)"[^>]*>([\s\S]*?)<\/tbody>/g)];
    assert.deepEqual(new Set(records.map(match => Number(match[1]))), new Set(providers.map(p => p.id)));
    for (const [, , body] of records) {
      assert.match(body, /<tr><th scope="rowgroup">.*?<\/th><td>[\s\S]*?<\/td><\/tr>\s*<tr><td colspan="2" class="entry-facts">[\s\S]*?<\/td><\/tr>/);
    }
    assert.match(html, /<th scope="col">Product<\/th>/);
  }
});

test('handles multi-category entries, old entities, absent fields and unusable URLs', () => {
  const row = {
    id: 42, name: 'A &amp; B <Studio>', placement: 'Main', url: 'an invalid URL',
    description: '"Colour" & light', categoryIds: [2, 1], headquarters: ['Sydney'],
  };
  const small = { version: 1, categories: [{ id: 2, name: 'Writing' }, { id: 1, name: 'Art' }], providers: [row], decisions: [] };
  const rendered = renderSite(small);
  const html = rendered['index.html'];
  for (const name of ['categories.html', 'read-all.html']) {
    const page = rendered[name];
    assert.match(page, /A &amp; B &lt;Studio&gt;/);
    assert.doesNotMatch(page, /&amp;amp;|href="an invalid URL"/);
    const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
  }
  assert.match(rendered['categories.html'], /2 categories · 1 product</);
  assert.ok(rendered['categories.html'].includes('href="category/1.html"'));
  assert.match(rendered['read-all.html'], /id="doc-main-category-2"/);
  assert.equal(html.match(/id="provider-42"/g).length, 1);
  assert.equal(html.match(/data-entry="42"/g).length, 2);
  assert.equal(html.match(/data-total="1"/g).length, 1);
  assert.match(html, /<th scope="rowgroup">A &amp; B &lt;Studio&gt;<\/th>/);
  assert.match(html, /&quot;Colour&quot; &amp; light/);
  assert.doesNotMatch(html, /&amp;amp;|href="an invalid URL"/);
  assert.ok(html.indexOf('id="category-1"') < html.indexOf('id="category-2"'));
  row.categoryIds = [];
  const uncategorised = renderSite(small)['index.html'];
  assert.match(uncategorised, /id="category-0"/);
  assert.match(uncategorised, /<dt>Headquarters<\/dt><dd>Sydney<\/dd>/);
});

test('direct category pages combine publicly listed products and escape names in share metadata', () => {
  const name = 'R&amp;D "Tools" <new>';
  const pages = renderSite({ version: 1, categories: [{ id: 1, name }, { id: 2, name: 'Unused' }], decisions: [], providers: [
    { id: 31, name: 'Primary', placement: 'Main', categoryIds: [1] },
    { id: 32, name: 'Specialist', placement: 'Extended', categoryIds: [1] },
    { id: 33, name: 'Other', placement: 'Main', categoryIds: [] },
  ] });
  const category = pages['category/1.html'];
  assert.ok(category.includes('<h1>R&amp;D &quot;Tools&quot; &lt;new&gt;</h1>'));
  assert.ok(category.includes('property="og:title" content="R&amp;D &quot;Tools&quot; &lt;new&gt; | Awesome Aussie"'));
  assert.ok(category.includes('id="provider-31"') && category.includes('id="provider-32"'));
  assert.doesNotMatch(category, /id="provider-33"|<new>|&amp;amp;/);
  assert.ok(pages['category/0.html'].includes('id="provider-33"'));
  assert.equal(pages['category/2.html'], undefined);
  assert.ok(pages['categories-extended.html'].includes('href="category/1.html#extended"'));
});

test('extended reasons and the archive review date, sources and reason travel with the product', () => {
  const small = { version: 1, categories: [], providers: [
    { id: 1, placement: 'Extended', name: 'Example', url: 'https://example.com', extendedReason: 'Changed ownership' },
    { id: 2, placement: 'Archive', name: 'Retired tool' },
  ], decisions: [{ providerId: 2, to: 'Archive', reason: 'Closed in June', date: '2026-07-01', sources: ['https://example.com/news'] }] };
  const html = renderSite(small);
  assert.match(html['EXTENDED.html'], /<th scope="rowgroup"><a href="https:\/\/example\.com\/">Example<\/a>/);
  assert.match(html['EXTENDED.html'], /Changed ownership/);
  const archive = html['ARCHIVE.html'];
  for (const value of ['Retired tool', 'Closed in June', 'datetime="2026-07-01"', 'href="https://example.com/news"']) assert.ok(archive.includes(value));
  small.decisions = [];
  assert.throws(() => renderSite(small), /Missing archive decision/);
});

test('search terms and visible comparison facts come from the listing', () => {
  const row = { id: 1, name: 'Paint', placement: 'Main', description: 'Mix colours', alternativeTo: 'Palette', headquarters: ['Perth'], previousNames: 'Mixr', linkedIn: 'https://example.com/company/paint' };
  const html = renderSite({ version: 1, categories: [], providers: [row], decisions: [] })['index.html'];
  assert.match(html, /data-search="Paint Mix colours Palette Perth Uncategorised Mixr"/);
  assert.match(html, /<dl class="quick-facts"><div><dt>Alternative to<\/dt><dd>Palette<\/dd><\/div><div><dt>Headquarters<\/dt><dd>Perth<\/dd><\/div><\/dl>\s*<details/);
});

test('About follows reviewed editorial updates, handles emphasis and safely renders links', () => {
  const blocks = {
    Contributing: 'Follow the [new form](https://example.com/new?a=1&b=2). **In review**.',
    LICENSE: 'Updated terms with <br> and [unusable link](invalid).',
    'Thank You': 'First paragraph.\n\nSecond paragraph.',
    GithubAbout: '## Intro\nSkip this section.\n### Browse the directory\n[Latest view](https://example.com/view)\n\nSecond browse paragraph.\n## Next heading\nUnrelated content.',
  };
  const html = renderSite({ version: 1, categories: [], providers: [], decisions: [], blocks })['about.html'];
  assert.match(html, /<a href="https:\/\/example.com\/new\?a=1&amp;b=2">new form<\/a>/);
  assert.match(html, /<strong>In review<\/strong>/);
  assert.match(html, /Updated terms with &lt;br&gt; and unusable link/);
  assert.match(html, /<p>First paragraph\.<\/p>\s*<p>Second paragraph\.<\/p>/);
  assert.ok(html.includes('Latest view') && html.includes('Second browse paragraph.'));
  assert.doesNotMatch(html, /href="invalid"|Unrelated content|Skip this section/);
});
