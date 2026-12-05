import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncIssues } from '../sync-github-issues.mjs';

test('issue sync recovers older submissions and is idempotent with a table-only token', async t => {
  const labels = ['Addition', 'Amendment', 'Removal'];
  const fields = [
    ...['Number', 'Title', 'Body', 'Link', 'CreatedAt', 'UpdatedAt'].map(name => ({ name, type: 'text' })),
    { name: 'Labels', type: 'multiple_select', select_options: labels.map((value, i) => ({ id: i + 1, value })) },
    { name: 'State', type: 'single_select', select_options: [{ id: 7, value: 'open' }, { id: 8, value: 'closed' }] },
    { name: 'Milestone', type: 'single_select', select_options: [] }, { name: 'Priority', type: 'single_select', select_options: [] },
  ];
  function issue(number, label) {
    return { number, title: `Issue ${number}`, body: 'Example', state: 'closed', milestone: null, created_at: '2020-01-01T00:00:00Z',
      updated_at: '2020-01-01T00:00:00Z', html_url: `https://github.com/test/example/issues/${number}`, labels: [{ name: label }] };
  }
  const submissions = [issue(1, 'Addition'), issue(2, 'Amendment'), issue(3, 'Removal'),
    { ...issue(4, 'Addition'), pull_request: {} }, issue(5, 'Question')];
  const rows = [];
  const writes = [];
  const oldGitHub = process.env.GITHUB_TOKEN;
  const oldBaserow = process.env.BASEROW_ISSUES_TOKEN;
  process.env.GITHUB_TOKEN = 'github-fixture';
  process.env.BASEROW_ISSUES_TOKEN = 'baserow-fixture';
  t.after(() => {
    if (oldGitHub === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = oldGitHub;
    if (oldBaserow === undefined) delete process.env.BASEROW_ISSUES_TOKEN;
    else process.env.BASEROW_ISSUES_TOKEN = oldBaserow;
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.hostname === 'api.github.com') {
      assert.equal(options.headers.Authorization, 'Bearer github-fixture');
      assert.equal(url.searchParams.has('since'), false);
      return Response.json(submissions);
    }
    assert.equal(url.hostname, 'api.baserow.io');
    assert.equal(options.headers.Authorization, 'Token baserow-fixture');
    if (url.pathname.includes('/fields/')) return Response.json(fields);
    assert.match(url.pathname, /\/rows\/table\/1061299\//);
    if (options.method === 'GET') return Response.json({ count: rows.length, next: null, results: rows });
    const payload = JSON.parse(options.body);
    writes.push(payload);
    if (options.method === 'POST') {
      rows.push({ ...payload, id: rows.length + 1, Number: String(payload.Number), Labels: payload.Labels.map(id => ({ id })), State: { id: payload.State } });
    } else {
      assert.equal(options.method, 'PATCH');
      Object.assign(rows.at(-1), payload);
    }
    return Response.json({});
  });
  await syncIssues();
  assert.deepEqual(writes.map(row => row.Number), [1, 2, 3]);
  assert.deepEqual(writes.map(row => row.Labels), [[1], [2], [3]]);
  await syncIssues();
  assert.equal(writes.length, 3);
  submissions[2].title = 'Revised removal';
  await syncIssues();
  assert.deepEqual(writes[3], { Title: 'Revised removal' });
});
