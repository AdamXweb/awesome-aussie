import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

// Checks the links readers can follow in the published lists: provider and game websites, Steam
// pages and archive evidence. It reads the committed snapshot, so it needs no Baserow credential.
// LinkedIn and Crunchbase refuse automated requests, so those links are not checked.
const repository = process.env.GITHUB_REPOSITORY || 'AdamXweb/awesome-aussie';
const label = 'link-check';
const title = 'Link check: published links need review';
const userAgent = `awesome-aussie-link-check (+https://github.com/${repository})`;
const blockedStatuses = new Set([401, 403, 429, 999]);

/** Every distinct public URL in the snapshot, with the listings that use it. */
export function linkTargets(directory) {
  const targets = new Map();
  const add = (url, use, evidence = false) => {
    if (!url) return;
    if (!targets.has(url)) targets.set(url, { url, uses: [], evidenceOnly: true });
    const target = targets.get(url);
    target.uses.push(use);
    target.evidenceOnly &&= evidence;
  };
  const names = new Map(directory.providers.map(provider => [provider.id, provider.name]));
  for (const provider of directory.providers) {
    if (provider.placement !== 'Archive') add(provider.url, `${provider.name} (${provider.placement} website)`);
  }
  for (const game of directory.games ?? []) {
    add(game.url, `${game.title} (game website)`);
    add(game.steamUrl, `${game.title} (Steam page)`);
  }
  for (const decision of directory.decisions) {
    for (const source of decision.sources) add(source, `${names.get(decision.providerId) ?? `Provider ${decision.providerId}`} (evidence, ${decision.date})`, true);
  }
  return [...targets.values()].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
}

// envato.com and elements.envato.com are one site; so are example.com.au and www.example.com.au.
export function siteDomain(url) {
  const labels = new URL(url).hostname.toLowerCase().split('.');
  const second = /^(com|net|org|edu|gov|asn|id|co)$/.test(labels.at(-2) ?? '') && labels.at(-1).length === 2;
  return labels.slice(second ? -3 : -2).join('.');
}

/** ok: reachable. blocked: the site refused an automated check, so it is not counted as broken. */
export function classify(result) {
  if (result.error) return 'broken';
  if (result.status >= 200 && result.status < 400) return 'ok';
  // Cloudflare answers automated requests with a 503 challenge page on some sites.
  if (blockedStatuses.has(result.status) || (result.status === 503 && result.challenge)) return 'blocked';
  return 'broken';
}

async function fetchOnce(url, method, timeout) {
  try {
    const response = await fetch(url, {
      method, redirect: 'follow', signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': userAgent, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    });
    await response.body?.cancel();
    const challenge = response.headers.has('cf-mitigated') || /cloudflare/i.test(response.headers.get('server') ?? '');
    return { status: response.status, finalUrl: response.url || url, challenge };
  } catch (error) {
    return { status: 0, error: error.cause?.code || error.name || 'network error' };
  }
}

export async function checkUrl(url, { timeout = 15000, retryDelay = 3000 } = {}) {
  // Some servers reject HEAD, so anything but a clear answer is retried with GET. A server error or
  // network failure gets one more try after a pause, so a brief outage is not reported.
  let result = await fetchOnce(url, 'HEAD', timeout);
  if (classify(result) !== 'ok') result = await fetchOnce(url, 'GET', timeout);
  if (classify(result) === 'broken' && (result.error || result.status >= 500)) {
    await new Promise(resolve => setTimeout(resolve, retryDelay));
    result = await fetchOnce(url, 'GET', timeout);
  }
  const state = classify(result);
  const moved = state === 'ok' && result.finalUrl && siteDomain(result.finalUrl) !== siteDomain(url) ? result.finalUrl : undefined;
  return { url, state, status: result.status, ...(result.error ? { error: result.error } : {}), ...(moved ? { movedTo: moved } : {}) };
}

async function pool(items, worker, size) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const index = next++; results[index] = await worker(items[index]); }
  }));
  return results;
}

export async function checkLinks(directory, { concurrency = 8, timeout = 15000, retryDelay = 3000 } = {}) {
  const targets = linkTargets(directory);
  const results = await pool(targets, async target => ({ ...target, ...(await checkUrl(target.url, { timeout, retryDelay })) }), concurrency);
  return {
    checkedAt: new Date().toISOString(), total: results.length,
    broken: results.filter(item => item.state === 'broken'),
    blocked: results.filter(item => item.state === 'blocked'),
    // Archive evidence often redirects by design (an acquired product's site lands on the buyer's).
    moved: results.filter(item => item.movedTo && !item.evidenceOnly),
  };
}

const escape = value => String(value).replace(/[|\\`*_[\]<>]/g, character => `\\${character}`);
const cell = url => url.replace(/\|/g, '%7C').replace(/\s/g, '%20');
const describe = item => item.error ? item.error : `HTTP ${item.status}`;

export function reportMarkdown(report) {
  const lines = [`Checked ${report.total} published links on ${report.checkedAt.slice(0, 10)}.`, ''];
  if (report.broken.length) {
    lines.push(`### Broken (${report.broken.length})`, '', 'Fix the URL in Baserow, or archive the listing with a dated reason and evidence.', '',
      '| Link | Result | Used by |', '| --- | --- | --- |',
      ...report.broken.map(item => `| ${cell(item.url)} | ${describe(item)} | ${item.uses.map(escape).join('<br>')} |`), '');
  }
  if (report.moved.length) {
    lines.push(`### Redirects to another domain (${report.moved.length})`, '', 'Check for a rebrand, an acquisition or a domain that has changed hands.', '',
      '| Link | Now goes to | Used by |', '| --- | --- | --- |',
      ...report.moved.map(item => `| ${cell(item.url)} | ${cell(item.movedTo)} | ${item.uses.map(escape).join('<br>')} |`), '');
  }
  if (report.blocked.length) {
    lines.push(`### Not verified (${report.blocked.length})`, '', 'These sites refused an automated check. Open them in a browser if they matter.', '',
      ...report.blocked.map(item => `- ${cell(item.url)} (${describe(item)})`), '');
  }
  if (!report.broken.length && !report.moved.length) lines.push('No broken or moved links.');
  return lines.join('\n').trimEnd() + '\n';
}

async function github(path, { method = 'GET', body } = {}) {
  const response = await fetch(new URL(path, 'https://api.github.com'), {
    method, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(`GitHub ${method} ${path} returned HTTP ${response.status}.`);
  return response.json();
}

/** Keep one open tracker issue while links need attention, and close it once they do not. */
export async function updateTracker(report) {
  if (!process.env.GITHUB_TOKEN) throw new Error('Set GITHUB_TOKEN to update the link-check issue.');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid GitHub repository.');
  const open = await github(`/repos/${repository}/issues?state=open&labels=${label}&per_page=10`);
  const existing = open.find(issue => !issue.pull_request);
  const needsReview = report.broken.length || report.moved.length;
  if (needsReview) {
    const body = reportMarkdown(report);
    if (existing) await github(`/repos/${repository}/issues/${existing.number}`, { method: 'PATCH', body: { body } });
    else await github(`/repos/${repository}/issues`, { method: 'POST', body: { title, body, labels: [label] } });
    return existing ? `Updated issue #${existing.number}.` : 'Opened a link-check issue.';
  }
  if (existing) {
    await github(`/repos/${repository}/issues/${existing.number}/comments`, { method: 'POST', body: { body: reportMarkdown(report) } });
    await github(`/repos/${repository}/issues/${existing.number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
    return `Closed issue #${existing.number}.`;
  }
  return 'No link-check issue needed.';
}

async function main() {
  const { values } = parseArgs({ options: {
    input: { type: 'string', default: 'data/directory.json' }, report: { type: 'string' }, issue: { type: 'boolean', default: false },
  } });
  const directory = JSON.parse(await readFile(values.input, 'utf8'));
  const report = await checkLinks(directory, {
    concurrency: Number(process.env.LINK_CHECK_CONCURRENCY) || 8, timeout: Number(process.env.LINK_CHECK_TIMEOUT_MS) || 15000,
  });
  const markdown = reportMarkdown(report);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Link check\n\n${markdown}`);
  if (values.report) await writeFile(values.report, JSON.stringify(report, null, 2) + '\n');
  if (values.issue) console.log(await updateTracker(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
