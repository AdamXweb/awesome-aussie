import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const template = new URL('../../website/share-card.html', import.meta.url);

export async function writeShareImages(cards, out) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    // The trusted local template loads the self-hosted fonts and SVGs as file URLs.
    args: ['--allow-file-access-from-files'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, offline: true });
    await page.goto(template.href);
    await page.evaluate(async () => {
      await Promise.all([document.fonts.load('570 98px Fraunces'), document.fonts.load('570 24px Inter')]);
    });
    await rm(out, { recursive: true, force: true });
    await mkdir(out, { recursive: true });
    for (const card of cards) {
      await page.evaluate(({ label, title }) => {
        document.querySelector('.label').textContent = label;
        const heading = document.querySelector('h1');
        heading.textContent = title;
        let size = 98;
        heading.style.fontSize = size + 'px';
        while (heading.offsetHeight > 240 && size > 12) {
          size -= 2;
          heading.style.fontSize = size + 'px';
        }
      }, card);
      await page.screenshot({ path: join(out, card.file) });
    }
  } finally {
    await browser.close();
  }
}
