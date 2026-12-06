import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { renderSite } from '../build-site.mjs';

// This function runs inside the generated harness, in the browser.
async function inspectFrames() {
  const result = document.querySelector('output');
  try {
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument;
      const record = doc.querySelector('[data-entry]');
      record.querySelector('details').open = true;
      await doc.fonts.ready;
      if (doc.documentElement.scrollWidth > frame.clientWidth) throw new Error('Horizontal overflow');
      const title = record.querySelector('th');
      const pairs = [title.parentElement, ...record.querySelectorAll('dl > div')];
      for (const pair of pairs) {
        const [label, value] = pair.children;
        if (label.getBoundingClientRect().right > value.getBoundingClientRect().left + 1) {
          throw new Error('Label and value overlap or stack at ' + frame.width);
        }
      }
      for (const field of record.querySelectorAll('th, dt, dd')) {
        const nodes = doc.createTreeWalker(field, NodeFilter.SHOW_TEXT);
        for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
          for (const word of node.textContent.matchAll(/\S+/g)) {
            const range = doc.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            const lines = new Set([...range.getClientRects()].map(rect => Math.round(rect.y)));
            if (lines.size !== 1) throw new Error(frame.width + 'px: ' + word[0]);
          }
        }
      }
    }
    result.textContent = 'passed';
  } catch (error) { result.textContent = error.message; }
}

test('phone columns keep product names, field labels and open record values readable', {
  skip: !process.env.CHROME_BIN && 'Set CHROME_BIN to run the browser layout test',
}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'directory-layout-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const fixture = {
    version: 1, categories: [{ id: 1, name: 'Productivity' }], decisions: [],
    providers: [{ id: 1, placement: 'Main', name: 'AutoReception', url: 'https://example.com',
      categoryIds: [1], description: 'Reception software', headquarters: ['Melbourne'],
      alternativeTo: 'Productboard, Salesforce', previousNames: 'Rentalrewards' }],
  };
  const page = renderSite(fixture)['index.html'];
  // Keep this local fixture independent of analytics and remote resources.
  await writeFile(join(folder, 'directory.html'), page.replace('<head>',
    '<head><meta http-equiv="Content-Security-Policy" content="default-src file:">'));
  await cp(new URL('../../website/assets/', import.meta.url), join(folder, 'site-assets'), { recursive: true });
  const frames = [320, 360, 375, 390, 430].map(width =>
    `<iframe width="${width}" height="1000" src="directory.html" style="border:0"></iframe>`).join('');
  const harness = join(folder, 'test.html');
  await writeFile(harness, `<!doctype html><output>pending</output>${frames}
    <script>window.addEventListener('load', ${inspectFrames.toString()})</script>`);
  const { stdout } = await promisify(execFile)(process.env.CHROME_BIN, [
    '--headless', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files',
    '--user-data-dir=' + join(folder, 'profile'), '--virtual-time-budget=10000', '--dump-dom', pathToFileURL(harness).href,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output>([^<]*)<\/output>/)?.[1], 'passed');
});
