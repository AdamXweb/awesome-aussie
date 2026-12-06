import { readFileSync } from 'node:fs';
import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { submissionForm } from './lib/directory-links.mjs';
import { publicUrl } from './export-directory.mjs';
import { writeShareImages } from './lib/share-images.mjs';

const assets = fileURLToPath(new URL('../website/', import.meta.url));
const wordmark = readFileSync(join(assets, 'assets/wordmark.svg'), 'utf8').trim();
export const readmeLogoPath = 'site-assets/readme-wordmark.svg';

// README renderers can choose a theme independently of the browser. Pair the
// ink and paper inside the image so the wordmark has contrast in either case.
function readmeWordmark() {
  const inset = wordmark.replace('<svg ', '<svg x="22" y="14" width="176" height="90" ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 118" role="img" aria-labelledby="brand-title">
<title id="brand-title">Awesome Aussie</title>
<style>@media (prefers-color-scheme: dark) { #paper { fill: #28352f } #ink { color: #f4eade } }</style>
<rect id="paper" width="220" height="118" rx="8" fill="#f4eade"/>
<g id="ink" color="#254d4d">${inset}</g>
</svg>\n`;
}
const repo = 'https://github.com/AdamXweb/awesome-aussie';
const mirror = 'https://codeberg.org/adamxweb/awesome-aussie';
const licence = 'https://creativecommons.org/publicdomain/zero/1.0/';
const siteUrl = 'https://awesome-aussie.com/';
const lists = ['Main', 'Extended', 'Archive'];
const categoryViews = { Main: 'Categories', Extended: 'ExtendedCategories' };
const views = {
  Main: { file: 'index.html', label: 'Main list', title: 'Software made in Australia', intro: 'Find an Australian alternative to your software.' },
  Extended: { file: 'EXTENDED.html', label: 'Extended', title: 'Extended list', intro: 'Explore specialist tools and products with Australian roots. Browse the reasons for inclusion.' },
  Archive: { file: 'ARCHIVE.html', label: 'Archive', title: 'Archive', intro: 'Look up a former listing, the reason it moved and the public evidence behind the decision.' },
  Categories: { file: 'categories.html', label: 'Categories', title: 'Browse by category', intro: 'Choose a category to compare its products in the directory.' },
  ExtendedCategories: { file: 'categories-extended.html', label: 'Categories', title: 'Extended list by category', intro: 'Choose a category to explore specialist tools and products with Australian roots.' },
  ReadAll: { file: 'read-all.html', label: 'Read all', title: 'Read the full directory', intro: 'Read the main list, extended list and archive together, or jump straight to a category.' },
  About: { file: 'about.html', label: 'About', title: 'About the directory', intro: 'Awesome Aussie is a community-maintained directory started by Adam Kostarelas to help people find Australian software and digital services.' },
};
const decode = value => String(value ?? '').replace(/&amp;/g, '&');
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const text = value => escape(decode(value));
const compare = new Intl.Collator('en-AU', { sensitivity: 'base', numeric: true });
const byName = (a, b) => compare.compare(decode(a.name), decode(b.name)) || a.id - b.id;

const categoryFile = id => `category/${id}.html`;

function categoryView(category) {
  const name = decode(category.name);
  return { file: categoryFile(category.id), title: name, intro: `Explore Australian software in ${name} and compare the listed products.`, category: true };
}

function categoryLink(group, placement) {
  return categoryFile(group.id) + (placement === 'Extended' ? '#extended' : '');
}

function shareCard(view) {
  const stem = view.file === 'index.html' ? 'awesome-aussie' : view.file.replace(/\.html$/, '').replace('/', '-').toLowerCase();
  return { file: stem + '.png', title: view.title, label: view.category ? 'Software category' : 'Australian software directory' };
}

function external(label, url) {
  const safe = publicUrl(url);
  return safe ? `<a href="${escape(safe)}">${text(label)}</a>` : text(label);
}

function facts(rows, className = 'facts') {
  return `<dl class="${className}">${rows.filter(([, value]) => value).map(([label, value, style]) =>
    `<div${style ? ` class="${style}"` : ''}><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function table(title, rows, column = 'Description') {
  return `<table><caption class="sr-only">${text(title)}</caption><colgroup><col class="name-col"><col></colgroup>
    <thead><tr><th scope="col">Product</th><th scope="col">${column}</th></tr></thead>${rows.join('\n')}</table>`;
}

// The facts belong to the same row group as the product. Spanning both columns
// gives narrow screens room for a field label and its value side by side.
function productRecord(id, first, search, name, description, details) {
  return `<tbody data-entry="${id}" data-search="${text(search)}"${first ? ` id="provider-${id}"` : ''}>
    <tr><th scope="rowgroup">${name}</th><td>${description}</td></tr>
    <tr><td colspan="2" class="entry-facts">${details}</td></tr></tbody>`;
}

function groupProviders(data, providers) {
  const groups = [...data.categories, { id: 0, name: 'Uncategorised' }].sort(byName);
  return groups.map(category => ({
    ...category,
    rows: providers.filter(p => (p.categoryIds?.length ? p.categoryIds : [0]).includes(category.id)),
  })).filter(category => category.rows.length);
}

function providerRow(p, names, first) {
  const categoryNames = (p.categoryIds?.length ? p.categoryIds : [0]).map(id => names.get(id)).filter(Boolean);
  const profiles = [[p.linkedIn, 'LinkedIn'], [p.crunchbase, 'Crunchbase'], [p.issueUrl, 'GitHub issue']]
    .filter(([url]) => publicUrl(url)).map(([url, label]) => external(label, url)).join(' · ');
  const location = p.headquarters?.join(', ');
  const quick = [
    ['Why extended', p.placement === 'Extended' && text(p.extendedReason), 'explanation'],
    ['Alternative to', text(p.alternativeTo)], ['Headquarters', text(location)],
  ].filter(([, value]) => value);
  const fields = facts([
    ['Category', text(categoryNames.join(', '))], ['Company size', text(p.size?.join(', '))],
    ['Company type', text(p.companyType)], ['Founded', text(p.startDate)], ['Former name', text(p.previousNames)],
    ['Links', profiles],
  ]);
  const search = [p.name, p.description, p.alternativeTo, location, ...categoryNames, p.previousNames, p.extendedReason].filter(Boolean).join(' ');
  const details = `${quick.length ? facts(quick, 'quick-facts') : ''}
    <details class="record"><summary>Details<span class="sr-only"> for ${text(p.name)}</span></summary>${fields}</details>`;
  return productRecord(p.id, first, search, external(p.name, p.url), text(p.description), details);
}


function categoryIndex(groups) {
  return `<aside class="index" id="categories" aria-label="Category index"><details class="category-menu" open>
    <summary>Categories</summary><nav aria-label="Categories">${groups.map(g =>
      `<a href="#category-${g.id}" data-index="${g.id}"><span>${text(g.name)}</span><span class="index-count">${g.rows.length}</span></a>`).join('')}</nav></details></aside>`;
}

function listing(groups, placement) {
  const seen = new Set();
  const names = new Map(groups.map(g => [g.id, g.name]));
  return `<div class="list-layout">${categoryIndex(groups)}<div class="groups">${groups.map(g => {
    const rows = g.rows.map(p => {
      const first = !seen.has(p.id);
      seen.add(p.id);
      return providerRow(p, names, first);
    });
    const slug = decode(g.name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    return `<section class="category" id="category-${g.id}" data-group="${g.id}" data-slug="${escape(slug)}" aria-labelledby="heading-${g.id}">
      <h2 id="heading-${g.id}"><a href="${categoryLink(g, placement)}">${text(g.name)}</a></h2>${table(g.name, rows)}</section>`;
  }).join('')}</div></div>`;
}

const reviewDate = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const sourceNames = new Map([
  ['abr.business.gov.au', 'ABN Lookup'], ['publishednotices.asic.gov.au', 'ASIC notice'],
  ['announcements.asx.com.au', 'ASX announcement'], ['web.archive.org', 'Internet Archive'],
  ['atlassian.com', 'Atlassian'], ['briferrier.com.au', 'BRI Ferrier'], ['linkedin.com', 'LinkedIn'], ['woolworthsgroup.com.au', 'Woolworths Group'],
]);

function evidenceLinks(urls) {
  const sources = urls.map(publicUrl).filter(Boolean).map(href => {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./, '');
    const name = sourceNames.get(host) || host;
    const pdf = /\.pdf$/i.test(url.pathname) ? ' (PDF)' : '';
    let title = name;
    if (host === 'briferrier.com.au' && url.pathname.includes('/current-matters/')) title = name + ' case page';
    else if (host === 'atlassian.com' && url.pathname.endsWith('/assets-data-manager')) title = 'Atlassian Assets Data Manager';
    else if (url.pathname.includes('statutory-report-to-creditors')) title = 'Statutory report to creditors';
    else if (host === 'woolworthsgroup.com.au' && url.pathname.includes('/investors/reports/')) title = name + ' investor report';
    return { href, name: title + pdf };
  });
  const seen = new Map();
  return sources.map(({ href, name }) => {
    const index = (seen.get(name) || 0) + 1;
    seen.set(name, index);
    const label = sources.filter(s => s.name === name).length > 1 ? name + ' ' + index : name;
    return `<a href="${escape(href)}">${text(label).replaceAll('.', '.<wbr>')}</a>`;
  }).join(' · ');
}

function archive(data, providers) {
  const decisions = new Map(data.decisions.map(d => [d.providerId, d]));
  return table('Archived products and review decisions', providers.map(p => {
    const decision = decisions.get(p.id);
    if (decision?.to !== 'Archive') throw new Error(`Missing archive decision for provider ${p.id}.`);
    const date = reviewDate.format(new Date(decision.date + 'T00:00:00Z'));
    const details = facts([['Reviewed', `<time datetime="${text(decision.date)}">${text(date)}</time>`], ['Evidence', evidenceLinks(decision.sources)]]);
    return productRecord(p.id, true, [p.name, decision.reason, decision.date, date].join(' '), text(p.name), `<p class="decision-reason">${text(decision.reason)}</p>`, details);
  }), 'Decision &amp; evidence');
}

function countLabel(count, singular, plural = singular + 's') {
  return count + ' ' + (count === 1 ? singular : plural);
}

function navLink(key, label, current, parent, prefix = '') {
  const active = key === current ? 'page' : key === parent ? 'location' : '';
  return `<a href="${prefix}${views[key].file}"${active ? ` aria-current="${active}"` : ''}>${label}</a>`;
}

function scopeNav(current, categories = false) {
  const keys = categories ? Object.keys(categoryViews) : lists;
  return `<nav class="scope-nav" aria-label="${categories ? 'Category' : 'Directory'} lists">${keys.map(key =>
    navLink(categories ? categoryViews[key] : key, views[key].label, current)).join('')}</nav>`;
}

function categoryCards(groups, placement) {
  return `<div class="category-grid">${groups.map(g =>
    `<section class="category-card"><header><h2><a href="${categoryLink(g, placement)}">${text(g.name)}</a></h2>
    <span class="card-count">${countLabel(g.rows.length, 'product')}</span></header>
    <ul>${g.rows.map(p => `<li data-product="${p.id}">${external(p.name, p.url)}</li>`).join('')}</ul></section>`).join('')}</div>`;
}

function readTable(group, placement) {
  const columns = ['Product', 'Description', 'Alternative to', 'Headquarters'];
  const rows = group.rows.map(p => {
    const reason = placement === 'Extended' && p.extendedReason
      ? `<p class="read-reason"><span>Why extended</span> ${text(p.extendedReason)}</p>` : '';
    const values = [text(p.description) + reason, text(p.alternativeTo), text(p.headquarters?.join(', '))];
    return `<tr role="row" data-read-id="${p.id}"><th role="rowheader" scope="row">${external(p.name, p.url)}</th>
      ${values.map((value, i) => `<td role="cell"><span class="cell-label" aria-hidden="true">${columns[i + 1]}</span><div>${value || '—'}</div></td>`).join('')}</tr>`;
  });
  // The explicit roles preserve table navigation in browsers that map the stacked mobile layout to blocks.
  return `<table class="read-table" role="table"><caption class="sr-only">${text(group.name)} · ${views[placement].label}</caption>
    <thead role="rowgroup"><tr role="row">${columns.map(c => `<th role="columnheader" scope="col">${c}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${rows.join('')}</tbody></table>`;
}

function readAll(groups, providers, archived) {
  const sectionId = key => 'doc-' + key.toLowerCase();
  const links = lists.map(key => `<a href="#${sectionId(key)}">${views[key].label} <span>${providers[key].length}</span></a>`);
  const contents = Object.keys(categoryViews).map(key => `<div><strong>${views[key].label}</strong><ul>${groups[key].map(g =>
    `<li><a href="#${sectionId(key)}-category-${g.id}">${text(g.name)}</a></li>`).join('')}</ul></div>`);
  return `<article class="read-all"><nav class="doc-jumps" aria-label="Jump to a list">${links.join('')}</nav>
    <details class="doc-contents"><summary>Contents by category</summary><div>${contents.join('')}</div></details>
    ${lists.map(key => `<section id="${sectionId(key)}" class="doc-section"><h2>${views[key].label} <small>${countLabel(providers[key].length, 'product')}</small></h2>
    ${key === 'Archive' ? archived : groups[key].map(g => `<section id="${sectionId(key)}-category-${g.id}"><h3><a href="${categoryLink(g, key)}">${text(g.name)}</a></h3>${readTable(g, key)}</section>`).join('')}</section>`).join('')}</article>`;
}

function categoryDetail(category, placements, names) {
  const sections = placements.map(({ key, group }) => {
    const rows = group.rows.map(p => providerRow(p, names, true));
    return `<section id="${key.toLowerCase()}" class="category"><h2>${views[key].label}</h2>${table(category.name + ' · ' + views[key].label, rows)}</section>`;
  });
  const overview = views[categoryViews[placements[0].key]].file;
  return `<nav class="scope-nav" aria-label="Category navigation"><a href="../${overview}">All categories</a>
    ${placements.map(({ key, group }) => `<a href="#${key.toLowerCase()}">${views[key].label} (${group.rows.length})</a>`).join('')}</nav>${sections.join('')}`;
}

// The public editorial blocks use paragraphs, inline links and bold emphasis.
function editorialBlock(markdown = '') {
  return markdown.trim().split(/\n\s*\n/).filter(Boolean).map(paragraph => {
    let html = '';
    let start = 0;
    for (const match of paragraph.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*/g)) {
      html += text(paragraph.slice(start, match.index));
      html += match[3] ? `<strong>${text(match[3])}</strong>` : external(match[1], match[2]);
      start = match.index + match[0].length;
    }
    return `<p>${html}${text(paragraph.slice(start))}</p>`;
  }).join('\n');
}

// A linked sentence starts a new action. Keep its following explanation and
// preserve curator wording and destinations if the editorial block changes.
function contributionBlock(markdown = '') {
  const paragraphs = markdown.replace(/([.!?]) +(?=[^.!?\[\n]*\[[^\]\n]+\]\()/g, '$1\n\n').trim().split(/\n\s*\n/);
  const rows = new Map();
  for (const paragraph of paragraphs) {
    // Routes distinguish requests from tracking views without rewriting the reviewed copy.
    const href = publicUrl(paragraph.match(/\[[^\]]+\]\(([^)\s]+)\)/)?.[1]);
    if (!href) return editorialBlock(markdown);
    const { hostname, pathname } = new URL(href);
    let task;
    if ((hostname === 'baserow.io' && pathname.startsWith('/form/')) || (hostname === 'github.com' && pathname.includes('/issues/new'))) task = 'Submit';
    else if (hostname === 'baserow.io' && pathname.startsWith('/public/grid/')) task = 'Track progress';
    else if (hostname === 'github.com' && pathname.endsWith('/CONTRIBUTING.md')) task = 'Listing criteria';
    else return editorialBlock(markdown);
    rows.set(task, (rows.get(task) || '') + editorialBlock(paragraph));
  }
  return facts([...rows], 'facts actions-list');
}

function about(blocks = {}) {
  const browse = (blocks.GithubAbout || '').split(/^### Browse the directory[ \t]*\r?$/m)[1]?.split(/^#{1,6} /m)[0];
  return `<article class="about"><section id="intro"><h2>How the lists work</h2>${facts([
    ['Main list', '<a href="index.html">Browse working products</a> from teams operating in Australia. Each helps with a task people already use a global product for.'],
    ['Extended', '<a href="EXTENDED.html">Explore the extended list</a> for businesses with a different fit, such as overseas headquarters or a specialised audience.'],
    ['Archive', '<a href="ARCHIVE.html">Read past decisions</a> with the date, reason and sources for each move to the archive.'],
    ['Listing order', 'Products and categories are listed alphabetically. Listings are free and community reviewed.'],
  ])}</section>
  <section id="contributing"><h2>Suggest a change</h2>${contributionBlock(blocks.Contributing)}</section>
  <section id="data"><h2>Directory data</h2><p>Curators review submissions in Baserow. Approved changes reach this website through the project’s public Git history.</p>${facts([
    ['Downloads', '<a href="data/directory.json" download>JSON</a> · <a href="awesome-aussie.sqlite" download>SQLite database</a>'],
    ['Project', `<a href="${repo}">GitHub</a> · <a href="${mirror}">Codeberg mirror</a>`],
  ])}${editorialBlock(browse)}</section>
  <section id="license"><h2>Licence and credits</h2>${editorialBlock(blocks.LICENSE)}
  <div id="thank-you">${editorialBlock(blocks['Thank You'])}</div></section></article>`;
}


function searchField(id, label, placeholder) {
  return `<div class="search" hidden><label for="${id}">${label}</label>
    <div class="search-field"><span class="glass" aria-hidden="true"></span><input id="${id}" type="search" placeholder="${placeholder}" autocomplete="off" spellcheck="false"><kbd aria-hidden="true">/</kbd></div></div>`;
}

function search(count, categoryCount, current) {
  const searchLabels = { Main: 'Search the directory', Extended: 'Search the extended list', Archive: 'Search the archive' };
  const otherLists = lists.filter(key => key !== current).map(key => views[key]);
  return {
    toolbar: `<div class="toolbar">${searchField('search', searchLabels[current], current === 'Archive' ? 'Product or decision' : 'Product, alternative or city')}
    <p class="count" role="status" aria-live="polite" data-total="${count}">${count} products${categoryCount ? ` · ${categoryCount} categories` : ''}</p></div>`,
    empty: `<div class="empty" hidden><h2>No matches</h2><p>Try a different name or <button type="button" id="clear-search">clear the search</button>. Search the other lists: ${otherLists.map(v => `<a data-other href="${v.file}">${v.label}</a>`).join(' · ')}.</p></div>`,
  };
}

function categorySearch(count, groups) {
  return {
    toolbar: `<div class="toolbar">${searchField('category-search', 'Find a category or product', 'Category or product name')}
      <p class="count" role="status">${countLabel(groups, 'category', 'categories')} · ${countLabel(count, 'product')}</p></div>`,
    empty: '<div class="empty" hidden><h2>No matches</h2><p>Try another category or product name, or <button type="button" id="clear-search">clear the search</button>.</p></div>',
  };
}

function page(key, tools, content, v = views[key]) {
  const title = key === 'Main' ? 'Awesome Aussie | Software made in Australia' : `${escape(v.title)} | Awesome Aussie`;
  const canonical = siteUrl + (key === 'Main' ? '' : v.file);
  const card = shareCard(v);
  const image = siteUrl + 'site-assets/social/' + card.file;
  const imageAlt = escape('Awesome Aussie · ' + card.label + ' · ' + card.title);
  const prefix = v.category ? '../' : '';
  const categoryPage = Object.values(categoryViews).includes(key);
  const parent = categoryPage || v.category ? 'Categories' : lists.includes(key) ? 'Main' : key;
  const navigation = [['Main', 'Directory'], ['Categories', 'Categories'], ['ReadAll', 'Read all'], ['About', 'About']]
    .map(([section, label]) => navLink(section, label, key, parent, prefix)).join('');
  const scopes = categoryPage || lists.includes(key) ? scopeNav(key, categoryPage) : '';
  const heading = key === 'Main' ? 'Software <em>made in Australia</em>' : categoryPage ? 'Browse <em>by category</em>' : escape(v.title);
  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${escape(v.intro)}"><link rel="canonical" href="${canonical}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${escape(v.intro)}"><meta property="og:url" content="${canonical}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Awesome Aussie"><meta property="og:locale" content="en_AU">
<meta property="og:image" content="${image}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${imageAlt}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${image}"><meta name="twitter:image:alt" content="${imageAlt}">
<link rel="icon" href="${prefix}site-assets/favicon.svg" type="image/svg+xml"><meta name="theme-color" data-scheme="light" media="(prefers-color-scheme: light)" content="#f4eade">
<meta name="theme-color" data-scheme="dark" media="(prefers-color-scheme: dark)" content="#28352f">
<script src="${prefix}site-assets/appearance.js"></script><link rel="stylesheet" href="${prefix}site-assets/site.css"><script defer src="${prefix}site-assets/directory.js"></script>
<script data-collect-dnt="true" async defer src="https://a.awesome-aussie.com/latest.js"></script></head>
<body><a class="skip" href="#content">Skip to content</a>
<header class="mast"><div class="wrap mast-inner"><a class="brand" href="${prefix}index.html" aria-label="Awesome Aussie home">${wordmark}</a>
<nav class="primary" aria-label="Site">${navigation}</nav><div class="actions"><a class="suggest" href="${submissionForm}">Suggest an entry <span aria-hidden="true">↗</span></a>
<label class="appearance" hidden><span class="sr-only">Appearance</span><select id="appearance"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label></div></div></header>
<main id="content" tabindex="-1"><div class="hero"><div class="wrap hero-inner"><header class="intro"><h1>${heading}</h1><p>${escape(v.intro)}</p></header>${tools?.toolbar ?? ''}</div></div><div class="wrap directory-content">${scopes}${tools?.empty ?? ''}${content}</div></main>
<footer><div class="wrap foot"><div><strong>Awesome Aussie</strong><span>Community-maintained · <a href="${licence}">CC0 1.0</a></span></div><nav aria-label="Resources"><a href="${prefix}about.html#data">Directory data</a><a href="${repo}">GitHub</a><a href="${mirror}">Codeberg</a><a href="#content">Back to top ↑</a></nav></div></footer>
<noscript><img src="https://a.awesome-aussie.com/noscript.gif" alt="" width="1" height="1" referrerpolicy="no-referrer-when-downgrade"></noscript></body></html>\n`;
}

export function renderSite(data) {
  if (data.version !== 1) throw new Error('Unsupported snapshot version.');
  const pages = {};
  const providers = Object.fromEntries(lists.map(key => [key, data.providers.filter(p => p.placement === key).sort(byName)]));
  const groups = {};
  for (const [key, categoryView] of Object.entries(categoryViews)) {
    groups[key] = groupProviders(data, providers[key]);
    const count = providers[key].length;
    pages[views[key].file] = page(key, search(count, groups[key].length, key), listing(groups[key], key));
    pages[views[categoryView].file] = page(categoryView, categorySearch(count, groups[key].length), categoryCards(groups[key], key));
  }
  const archived = archive(data, providers.Archive);
  pages[views.Archive.file] = page('Archive', search(providers.Archive.length, 0, 'Archive'), archived);
  pages[views.ReadAll.file] = page('ReadAll', null, readAll(groups, providers, archived));
  pages[views.About.file] = page('About', null, about(data.blocks));
  const names = new Map(data.categories.map(c => [c.id, c.name]));
  names.set(0, 'Uncategorised');
  for (const [id, name] of names) {
    const placements = Object.entries(groups)
      .map(([key, list]) => ({ key, group: list.find(g => g.id === id) }))
      .filter(({ group }) => group);
    if (!placements.length) continue;
    const category = { id, name };
    const view = categoryView(category);
    pages[view.file] = page('Category', null, categoryDetail(category, placements, names), view);
  }
  return pages;
}

export async function writeSite(data, input, sqlite, out) {
  const pages = renderSite(data);
  await mkdir(join(out, 'data'), { recursive: true });
  await rm(join(out, 'category'), { recursive: true, force: true });
  await mkdir(join(out, 'category'));
  for (const [name, html] of Object.entries(pages)) await writeFile(join(out, name), html);
  await cp(join(assets, 'assets'), join(out, 'site-assets'), { recursive: true });
  await writeFile(join(out, readmeLogoPath), readmeWordmark());
  const cards = [...Object.values(views), ...data.categories.map(categoryView)];
  if (pages['category/0.html']) cards.push(categoryView({ id: 0, name: 'Uncategorised' }));
  await writeShareImages(cards.map(shareCard), join(out, 'site-assets/social'));
  await writeFile(join(out, '.nojekyll'), '');
  await copyFile(join(assets, 'sw.js'), join(out, 'sw.js'));
  await copyFile(input, join(out, 'data/directory.json'));
  await copyFile(sqlite, join(out, 'awesome-aussie.sqlite'));
}
