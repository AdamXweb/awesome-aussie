import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSchema, schema, schemaProblems } from '../lib/baserow-schema.mjs';
import { checkLinks, linkTargets, reportMarkdown, siteDomain, updateTracker } from '../check-links.mjs';

function fieldsFor(spec) {
  return Object.entries(spec.fields).map(([name, expected]) => ({
    name, type: expected.types?.[0] ?? 'text',
    select_options: (expected.options ?? []).map((value, id) => ({ id, value })),
  }));
}

test('schema check accepts the expected tables and names every mismatch', async () => {
  for (const spec of Object.values(schema)) assert.deepEqual(schemaProblems(fieldsFor(spec), spec), []);
  const fields = fieldsFor(schema.providers)
    .filter(field => field.name !== 'Description')
    .map(field => field.name === 'HQ' ? { ...field, type: 'text' } : field)
    .map(field => field.name === 'Status' ? { ...field, select_options: field.select_options.filter(o => o.value !== 'Archived') } : field);
  assert.deepEqual(schemaProblems(fields, schema.providers), [
    'Providers: missing field "Description".',
    'Providers: "HQ" is text, expected multiple_select or link_row or lookup.',
    'Providers: "Status" has no "Archived" option.',
  ]);
  const paths = [];
  const request = async (path, params, options) => { paths.push([path, options?.tokenName]); return fieldsFor(Object.values(schema).find(s => path.includes(`/${s.defaultId}/`))); };
  await checkSchema(['providers', 'issues'], { request });
  assert.deepEqual(paths, [['/api/database/fields/table/1061296/', undefined], ['/api/database/fields/table/1061299/', 'BASEROW_ISSUES_TOKEN']]);
  await assert.rejects(checkSchema(['blocks'], { request: async () => [] }), /README blocks: missing field "Name"\./);
});

const directory = {
  providers: [
    { id: 1, name: 'Wombat', placement: 'Main', url: 'https://wombat.example/' },
    { id: 2, name: 'Echidna', placement: 'Extended', url: 'https://gone.example/' },
    { id: 4, name: 'Store', placement: 'Extended', url: 'https://store.example/app/1' },
    { id: 3, name: 'Former', placement: 'Archive' },
  ],
  decisions: [{ providerId: 3, date: '2026-12-03', sources: ['https://news.example/closure', 'https://wombat.example/'] }],
};

test('link check covers published links once and classifies each result', async t => {
  assert.deepEqual(linkTargets(directory).map(item => [item.url, item.uses.length]), [
    ['https://gone.example/', 1], ['https://news.example/closure', 1], ['https://store.example/app/1', 1], ['https://wombat.example/', 2],
  ]);
  const methods = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    methods.push(`${options.method} ${url}`);
    if (url.startsWith('https://gone.')) return new Response(null, { status: options.method === 'HEAD' ? 405 : 404 });
    if (url.startsWith('https://news.')) return new Response(null, { status: 503, headers: { server: 'cloudflare' } });
    if (url.startsWith('https://store.')) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    const response = new Response('ok', { status: 200 });
    Object.defineProperty(response, 'url', { value: 'https://www.someone-else.example/' });
    return response;
  });
  const report = await checkLinks(directory, { concurrency: 2, retryDelay: 0 });
  assert.equal(report.total, 4);
  assert.deepEqual(report.broken.map(item => [item.url, item.status, item.error]), [['https://gone.example/', 404, undefined], ['https://store.example/app/1', 0, 'ENOTFOUND']]);
  assert.deepEqual(report.blocked.map(item => item.url), ['https://news.example/closure']);
  assert.deepEqual(report.moved.map(item => item.movedTo), ['https://www.someone-else.example/']);
  assert.ok(methods.includes('GET https://gone.example/'));
  assert.equal(methods.filter(method => method === 'GET https://store.example/app/1').length, 2, 'network failures are retried once');
  assert.equal(siteDomain('https://elements.envato.com/'), 'envato.com');
  assert.equal(siteDomain('https://www.withmarmalade.com.au/'), 'withmarmalade.com.au');
  const markdown = reportMarkdown(report);
  assert.match(markdown, /\| https:\/\/gone\.example\/ \| HTTP 404 \| Echidna \(Extended website\) \|/);
  assert.match(markdown, /Wombat \(Main website\)<br>Former \(evidence, 2026-12-03\)/);
});

test('tracker issue opens while links need review and closes once they are fixed', async t => {
  const old = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'github-fixture';
  t.after(() => { if (old === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = old; });
  let issues = [];
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(`${options.method} ${url.pathname}`);
    if (options.method === 'GET') return Response.json(issues);
    return Response.json({});
  });
  const broken = { checkedAt: '2026-12-05T00:00:00Z', total: 1, broken: [{ url: 'https://gone.example/', status: 404, uses: ['Echidna'] }], blocked: [], moved: [] };
  assert.equal(await updateTracker(broken), 'Opened a link-check issue.');
  issues = [{ number: 9 }];
  assert.equal(await updateTracker(broken), 'Updated issue #9.');
  assert.equal(await updateTracker({ ...broken, broken: [] }), 'Closed issue #9.');
  assert.deepEqual(calls.filter(call => !call.startsWith('GET')), [
    'POST /repos/AdamXweb/awesome-aussie/issues', 'PATCH /repos/AdamXweb/awesome-aussie/issues/9',
    'POST /repos/AdamXweb/awesome-aussie/issues/9/comments', 'PATCH /repos/AdamXweb/awesome-aussie/issues/9',
  ]);
});
