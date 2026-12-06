import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { chromium, webkit } from 'playwright-core';

// Run pnpm test:e2e with CHROME_BIN set, or install Chromium with pnpm exec playwright-core install chromium.
const snapshot = await readFile('data/directory.json');
const data = JSON.parse(snapshot);
const categories = new Map(data.categories.map(c => [c.id, c.name]));
categories.set(0, 'Uncategorised');
const decisions = new Map(data.decisions.map(d => [d.providerId, d]));
const text = value => String(value ?? '').replaceAll('&amp;', '&');
const links = values => values.filter(Boolean).map(value => new URL(value).href);
const byName = new Intl.Collator('en-AU', { numeric: true, sensitivity: 'base' });
const sortNamed = (a, b) => byName.compare(text(a.name), text(b.name)) || a.id - b.id;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
let server, browser, origin;

before(async () => {
  const dir = process.env.E2E_SITE_DIR || 'dist/site';
  const files = new Map();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      files.set('/' + relative(dir, path).split(sep).join('/'), await readFile(path));
    }
  }
  assert.ok(files.has('/index.html'), 'Build the directory before running the browser tests');
  server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const name = path === '/' ? '/index.html' : path;
    response.writeHead(files.has(name) ? 200 : 404, { 'Content-Type': types[extname(name)] || 'application/octet-stream' });
    response.end(files.get(name));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const engine = process.env.E2E_BROWSER || 'chromium';
  assert.ok(['chromium', 'webkit'].includes(engine), 'E2E_BROWSER must be chromium or webkit');
  browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_BIN });
});

after(async () => {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
});

async function openPage(t, options = {}) {
  const context = await browser.newContext(options);
  // Reading the site in CI should not count as a real visitor.
  await context.route('https://a.awesome-aussie.com/**', route => route.fulfill({ status: 204 }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(origin + '/') && response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  await page.goto(origin);
  return page;
}

async function navigate(page, label, region = ['Main list', 'Extended', 'Archive'].includes(label) ? 'Directory lists' : 'Site') {
  const link = page.getByRole('navigation', { name: region, exact: true }).getByRole('link', { name: label, exact: true });
  const target = new URL(await link.getAttribute('href'), page.url()).href;
  await Promise.all([page.waitForURL(target, { waitUntil: 'load' }), link.click()]);
}

for (const placement of ['Main', 'Extended', 'Archive']) {
  test(placement + ' displays and finds every published record', async t => {
    const page = await openPage(t);
    if (placement !== 'Main') await navigate(page, placement);
    const products = data.providers.filter(p => p.placement === placement).sort(sortNamed);
    const archived = placement === 'Archive';
    const groups = archived ? [] : [...categories].map(([id, name]) => ({ id, name,
      products: products.filter(p => (p.categoryIds.length ? p.categoryIds : [0]).includes(id)),
    })).filter(group => group.products.length).sort(sortNamed);
    assert.deepEqual(await page.locator('[data-index]').evaluateAll(nodes => nodes.map(a => [a.hash, a.firstElementChild.textContent, +a.lastElementChild.textContent])),
      groups.map(g => ['#category-' + g.id, text(g.name), g.products.length]));
    const rows = page.locator('tbody[data-entry]');
    const expected = archived ? products : groups.flatMap(g => g.products);
    assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(row => row.closest('[data-group]')?.id ?? null)),
      archived ? products.map(() => null) : groups.flatMap(g => g.products.map(() => 'category-' + g.id)));
    assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(row => +row.dataset.entry)), expected.map(p => p.id));
    assert.deepEqual(await page.locator('[id^="provider-"]').evaluateAll(nodes => nodes.map(row => row.id).sort()),
      products.map(p => 'provider-' + p.id).sort());
    assert.equal(await page.getByRole('status').textContent(), products.length + ' products' + (groups.length ? ' · ' + groups.length + ' categories' : ''));

    for (const summary of await rows.locator('summary').all()) await summary.click();
    const rendered = await rows.evaluateAll(nodes => nodes.map(row => {
      const heading = row.querySelector('th');
      const description = row.querySelector('td');
      return {
        id: +row.dataset.entry, name: heading.textContent, url: heading.querySelector('a')?.href,
        description: description.firstChild?.textContent ?? '', reviewed: row.querySelector('time')?.dateTime,
        facts: Object.fromEntries([...row.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent])),
        links: [...row.querySelectorAll('.entry-facts a')].map(a => a.href), open: row.querySelector('details')?.open,
      };
    }));
    for (const [i, p] of expected.entries()) {
      const row = rendered[i];
      assert.equal(row.name, text(p.name), p.name);
      if (archived) {
        const decision = decisions.get(p.id);
        assert.equal(row.description, text(decision.reason), p.name);
        assert.equal(row.reviewed, decision.date, p.name);
        const date = new Date(decision.date + 'T00:00:00Z');
        assert.equal(row.facts.Reviewed, date.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), p.name);
        assert.deepEqual(row.links, links(decision.sources), p.name);
      } else {
        assert.equal(row.open, true, p.name);
        assert.equal(row.url, links([p.url])[0], p.name);
        assert.equal(row.description, text(p.description), p.name);
        const reason = placement === 'Extended' && p.extendedReason;
        assert.equal(row.facts['Why extended'], reason ? text(reason) : undefined, p.name);
        const fields = { 'Alternative to': p.alternativeTo, Headquarters: p.headquarters.join(', '),
          Category: (p.categoryIds.length ? p.categoryIds : [0]).map(id => categories.get(id)).join(', '),
          'Company size': p.size.join(', '), 'Company type': p.companyType, Founded: p.startDate, 'Former name': p.previousNames };
        for (const [label, value] of Object.entries(fields)) assert.equal(row.facts[label], value ? text(value) : undefined, p.name + ' / ' + label);
        assert.deepEqual(row.links, links([p.linkedIn, p.crunchbase, p.issueUrl]), p.name);
      }
    }
    for (const p of products) {
      await page.getByRole('searchbox').fill(text(p.name));
      const visible = await page.locator('[data-entry]:visible').evaluateAll(nodes => nodes.map(row => +row.dataset.entry));
      assert.equal(visible.filter(id => id === p.id).length, expected.filter(row => row.id === p.id).length, p.name);
      assert.equal(await page.getByRole('status').textContent(), new Set(visible).size + ' of ' + products.length + ' products');
    }
    t.diagnostic(products.length + ' unique products, ' + expected.length + ' published rows');
  });
}

test('mobile category navigation, shared queries, appearance and old bookmarks', async t => {
  const page = await openPage(t, { viewport: { width: 320, height: 720 }, colorScheme: 'light' });
  await page.locator('.category-menu summary').click();
  const category = page.locator('[data-index]').first();
  const anchor = await category.getAttribute('href');
  await category.click();
  assert.equal(new URL(page.url()).hash, anchor);
  await page.locator('[data-index][aria-current="location"][href="' + anchor + '"]').waitFor({ state: 'attached' });
  await page.locator('summary').filter({ hasText: 'Details' }).first().click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.keyboard.press('/');
  const input = page.getByRole('searchbox');
  assert.equal(await input.evaluate(el => el === document.activeElement), true);
  const comparable = data.providers.find(p => p.placement === 'Main' && p.alternativeTo);
  await input.fill(text(comparable.alternativeTo));
  assert.ok(await page.locator('#provider-' + comparable.id).isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(), '');
  await input.fill('unknown-product-e2e');
  await page.getByRole('heading', { name: 'No matches' }).waitFor();
  await page.locator('[data-index][aria-current]').waitFor({ state: 'detached' });
  await page.locator('.empty').getByRole('link', { name: 'Extended' }).click();
  assert.equal(await input.inputValue(), 'unknown-product-e2e');
  await page.getByRole('button', { name: 'clear the search' }).click();
  const appearance = page.getByRole('combobox', { name: 'Appearance' });
  await appearance.selectOption('dark');
  await navigate(page, 'Archive');
  assert.equal(await appearance.inputValue(), 'dark');
  assert.equal(await page.locator('meta[data-scheme=dark]').getAttribute('media'), 'all');
  await appearance.selectOption('light');
  await navigate(page, 'About');
  assert.equal(await appearance.inputValue(), 'light');
  await appearance.selectOption('system');
  await page.goto(origin + '/#/extended.md');
  await page.waitForURL('**/EXTENDED.html');
  await page.goto(origin + '/#/.github/contributing');
  await page.waitForURL('**/about.html#contributing');
});

test('directory and native details work with JavaScript disabled', async t => {
  const page = await openPage(t, { javaScriptEnabled: false });
  for (const placement of ['Main', 'Extended', 'Archive']) {
    if (placement !== 'Main') await navigate(page, placement);
    assert.equal(await page.locator('tbody[id^="provider-"]:visible').count(), data.providers.filter(p => p.placement === placement).length);
    assert.equal(await page.getByRole('searchbox').count(), 0);
    if (placement !== 'Archive') {
      const details = page.locator('details.record').first();
      await details.locator('summary').click();
      assert.ok(await details.locator('dl').isVisible());
    }
  }
  await navigate(page, 'About');
  await page.getByRole('heading', { name: 'Directory data' }).waitFor();
});

test('category browsing filters by category and product and links to its shareable page', async t => {
  const page = await openPage(t, { viewport: { width: 320, height: 720 } });
  await navigate(page, 'Categories');
  for (const placement of ['Main', 'Extended']) {
    if (placement === 'Extended') await navigate(page, 'Extended', 'Category lists');
    const products = data.providers.filter(p => p.placement === placement).sort(sortNamed);
    const groups = [...categories].map(([id, name]) => ({
      id, name, products: products.filter(p => (p.categoryIds.length ? p.categoryIds : [0]).includes(id)),
    })).filter(g => g.products.length).sort(sortNamed);
    const cards = page.locator('.category-card');
    const actual = await cards.evaluateAll(nodes => nodes.map(card => ({
      category: card.querySelector('h2 a').textContent, target: card.querySelector('h2 a').getAttribute('href'),
      products: [...card.querySelectorAll('li')].map(li => [+li.dataset.product, li.textContent, li.querySelector('a')?.href]),
    })));
    const fragment = placement === 'Extended' ? '#extended' : '';
    assert.deepEqual(actual, groups.map(g => ({
      category: text(g.name), target: 'category/' + g.id + '.html' + fragment,
      products: g.products.map(p => [p.id, text(p.name), links([p.url])[0]]),
    })));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const product = products.find(p => p.categoryIds.length > 1) || products[0];
    const input = page.getByRole('searchbox');
    await input.fill(text(product.name));
    const visible = await page.locator('[data-product]:visible').evaluateAll(rows => rows.map(row => +row.dataset.product));
    assert.equal(visible.filter(id => id === product.id).length, product.categoryIds.length || 1);
    const count = new Set(visible).size;
    assert.ok((await page.getByRole('status').textContent()).endsWith(' · ' + count + (count === 1 ? ' product' : ' products')));
    await input.fill('unknown-product-e2e');
    await page.getByRole('button', { name: 'clear the search' }).click();
    assert.equal(await input.evaluate(el => el === document.activeElement), true);
    await input.fill(text(groups[0].name));
    assert.equal(await cards.first().locator('li:visible').count(), groups[0].products.length);
    await cards.first().getByRole('heading').getByRole('link').click();
    await page.waitForURL('**/category/' + groups[0].id + '.html' + fragment);
    assert.equal(await page.locator('h1').textContent(), text(groups[0].name));
    assert.equal(await page.locator('.primary [aria-current]').textContent(), 'Categories');
    assert.ok(await page.locator('#' + placement.toLowerCase()).isVisible());
    await navigate(page, 'Categories');
  }
});

test('every direct page exposes a distinct full-size social image before JavaScript', async t => {
  const page = await openPage(t, { javaScriptEnabled: false });
  const active = data.providers.filter(p => ['Main', 'Extended'].includes(p.placement));
  const ids = new Set(active.flatMap(p => p.categoryIds.length ? p.categoryIds : [0]));
  const routes = ['/', '/EXTENDED.html', '/ARCHIVE.html', '/categories.html', '/categories-extended.html', '/read-all.html', '/about.html',
    ...[...ids].map(id => '/category/' + id + '.html')];
  const images = new Set();
  async function checkPng(path) {
    const response = await page.request.get(origin + path);
    assert.equal(response.status(), 200, path);
    const bytes = await response.body();
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], path);
    assert.equal(bytes.readUInt32BE(16), 1200, path);
    assert.equal(bytes.readUInt32BE(20), 630, path);
  }
  for (const path of routes) {
    await page.goto(origin + path);
    const meta = page.locator('head');
    const url = await meta.locator('[property="og:image"]').getAttribute('content');
    assert.ok(url.startsWith('https://awesome-aussie.com/site-assets/social/'), path);
    assert.equal(await meta.locator('[name="twitter:image"]').getAttribute('content'), url);
    assert.equal(await meta.locator('[name="twitter:card"]').getAttribute('content'), 'summary_large_image');
    assert.equal(await meta.locator('[property="og:url"]').getAttribute('content'), 'https://awesome-aussie.com' + path);
    assert.equal(await meta.locator('[rel="canonical"]').getAttribute('href'), 'https://awesome-aussie.com' + path);
    const alt = await meta.locator('[property="og:image:alt"]').getAttribute('content');
    assert.ok(alt.includes('Awesome Aussie'), path);
    assert.ok(!images.has(url), path);
    images.add(url);
    await checkPng(new URL(url).pathname);
    if (path.startsWith('/category/')) {
      assert.ok(alt.includes(await page.locator('h1').innerText()), path);
      const id = Number(path.match(/(\d+)\.html$/)[1]);
      const expected = active.filter(p => (p.categoryIds.length ? p.categoryIds : [0]).includes(id));
      assert.deepEqual(new Set(await page.locator('[data-entry]').evaluateAll(nodes => nodes.map(n => +n.dataset.entry))), new Set(expected.map(p => p.id)));
    }
  }
  for (const category of data.categories.filter(c => !ids.has(c.id))) await checkPng('/site-assets/social/category-' + category.id + '.png');
});

test('Categories and the complete linked reading view work without JavaScript', async t => {
  const page = await openPage(t, { javaScriptEnabled: false });
  await navigate(page, 'Categories');
  assert.equal(await page.getByRole('searchbox').count(), 0);
  assert.ok(await page.locator('.category-card li').first().isVisible());
  await navigate(page, 'Read all');
  assert.equal(await page.locator('.primary [aria-current]').textContent(), 'Read all');
  for (const placement of ['Main', 'Extended', 'Archive']) {
    const id = 'doc-' + placement.toLowerCase();
    const section = page.locator('#' + id);
    const products = data.providers.filter(p => p.placement === placement);
    const rows = await section.locator('[data-read-id], [data-entry]').evaluateAll(nodes => nodes.map(row => ({
      id: +(row.dataset.readId ?? row.dataset.entry), name: row.querySelector('th').textContent,
      url: row.querySelector('th a')?.href, description: row.querySelector('td').textContent,
      fields: [...row.querySelectorAll('td > div')].map(el => el.textContent), reviewed: row.querySelector('time')?.dateTime,
      sources: [...row.querySelectorAll('.facts a')].map(a => a.href),
    })));
    assert.deepEqual(new Set(rows.map(row => row.id)), new Set(products.map(p => p.id)));
    for (const p of products) {
      const matches = rows.filter(row => row.id === p.id);
      assert.equal(matches.length, placement === 'Archive' ? 1 : p.categoryIds.length || 1);
      for (const row of matches) {
        assert.equal(row.name, text(p.name));
        if (placement === 'Archive') {
          const decision = decisions.get(p.id);
          assert.equal(row.description, text(decision.reason));
          assert.equal(row.reviewed, decision.date);
          assert.deepEqual(row.sources, links(decision.sources));
        } else {
          assert.equal(row.url, links([p.url])[0]);
          assert.equal(row.fields[0], text(p.description) + (placement === 'Extended' && p.extendedReason ? 'Why extended ' + text(p.extendedReason) : ''));
          assert.equal(row.fields[1], text(p.alternativeTo) || '—');
          assert.equal(row.fields[2], text(p.headquarters.join(', ')) || '—');
        }
      }
    }
    await page.locator('.doc-jumps a[href="#' + id + '"]').click();
    assert.equal(new URL(page.url()).hash, '#' + id);
  }
  await page.locator('.doc-contents summary').click();
  assert.ok(await page.locator('.doc-contents a').evaluateAll(nodes => nodes.every(a => document.getElementById(a.hash.slice(1)))));
  await page.locator('.doc-contents a').last().click();
  assert.match(new URL(page.url()).hash, /^#doc-extended-category-/);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Read all at ' + width);
    assert.ok(await page.locator('[data-read-id]').first().isVisible());
  }
});

test('About downloads contain the published snapshot and decision history', async t => {
  const page = await openPage(t);
  await navigate(page, 'About');
  async function download(name, filename) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name, exact: true }).click()]);
    assert.equal(file.suggestedFilename(), filename);
    assert.equal(await file.failure(), null);
    return file.path();
  }
  assert.deepEqual(await readFile(await download('JSON', 'directory.json')), snapshot);
  const db = new DatabaseSync(await download('SQLite database', 'awesome-aussie.sqlite'), { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(db.prepare('SELECT id, name, placement FROM providers ORDER BY id').all().map(r => [r.id, r.name, r.placement]),
      [...data.providers].sort((a, b) => a.id - b.id).map(p => [p.id, p.name, p.placement]));
    const rows = db.prepare('SELECT * FROM decisions ORDER BY id').all();
    const sources = db.prepare('SELECT url FROM decision_sources WHERE decision_id = ? ORDER BY url');
    assert.deepEqual(rows.map(r => ({ providerId: r.provider_id, date: r.reviewed_on, from: r.previous_placement, to: r.placement,
      reason: r.reason, sources: sources.all(r.id).map(s => s.url) })), data.decisions.map(d => ({ ...d, sources: [...d.sources].sort() })));
  } finally { db.close(); }
});
