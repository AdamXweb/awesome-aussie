function restoreBookmark() {
  if (!location.hash.startsWith('#/')) return;
  const [route, query] = location.hash.slice(2).split('?');
  const pages = {
    '': 'index.html', readme: 'index.html', extended: 'EXTENDED.html', archive: 'ARCHIVE.html',
    '.github/contributing': 'about.html#contributing', '.github/credits': 'about.html#thank-you',
    '.github/code_of_conduct': 'https://github.com/AdamXweb/awesome-aussie/blob/main/.github/CODE_OF_CONDUCT.md',
  };
  const path = route.toLowerCase().replace(/\.md$/, '');
  if (!Object.hasOwn(pages, path)) return;
  const id = new URLSearchParams(query).get('id') || '';
  const aboutIds = { contributing: 'contributing', 'thank-you': 'thank-you', license: 'license', 'browse-the-directory': 'data' };
  let destination = pages[path];
  if (!destination.includes('#') && !destination.startsWith('https:')) {
    if (Object.hasOwn(aboutIds, id)) destination = 'about.html#' + aboutIds[id];
    else if (id && id !== 'intro') destination += '#' + encodeURIComponent(id);
  }
  location.replace(destination);
}

function restoreCategory() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  if (!id || document.getElementById(id)) return;
  const category = [...document.querySelectorAll('[data-slug]')].find(group => group.dataset.slug === id);
  if (category) {
    location.replace('#' + category.id);
    category.scrollIntoView();
  }
}

function enableAppearance() {
  const select = document.querySelector('#appearance');
  select.value = document.documentElement.dataset.appearance || 'system';
  select.parentElement.hidden = false;
  select.addEventListener('change', () => {
    applyAppearance(select.value);
    try { localStorage.setItem('awesome-aussie-appearance', select.value); } catch { /* Use the selection for this page. */ }
  });
}

function trackCategory(groups, signal) {
  if (!groups.length) return;
  let selected, frame;
  function update() {
    frame = 0;
    const visible = groups.filter(({ group }) => !group.hidden);
    const atEnd = window.scrollY > 0 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    const current = atEnd ? visible.at(-1) : visible.findLast(({ group }) => group.getBoundingClientRect().top <= 40) || visible[0];
    const next = current?.link;
    if (next === selected) return;
    selected?.removeAttribute('aria-current');
    next?.setAttribute('aria-current', 'location');
    selected = next;
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }
  const options = { passive: true, signal };
  window.addEventListener('scroll', schedule, options);
  window.addEventListener('resize', schedule, options);
  signal?.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  return schedule;
}

const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('en-AU');

function enableSearch(signal) {
  const input = document.getElementById('search');
  if (!input) return;
  const records = [...document.querySelectorAll('[data-entry]')].map(row => ({
    row, text: fold(row.dataset.search),
  }));
  const groups = [...document.querySelectorAll('[data-group]')].map(group => ({
    group, link: document.querySelector(`[data-index="${group.dataset.group}"]`),
  }));
  const updateCategory = trackCategory(groups, signal);
  const status = document.querySelector('.count');
  const original = status.textContent;
  const empty = document.querySelector('.empty');
  const content = document.querySelector('.list-layout') || document.querySelector('main table');
  const otherLinks = [...empty.querySelectorAll('[data-other]')];
  bindSearch(input, signal, (words, query) => {
    const matches = new Set();
    for (const { row, text } of records) {
      row.hidden = !words.every(word => text.includes(word));
      if (!row.hidden) matches.add(row.dataset.entry);
    }
    for (const { group, link } of groups) {
      const visible = group.querySelectorAll('[data-entry]:not([hidden])').length;
      group.hidden = !visible;
      link.hidden = !visible;
      link.querySelector('.index-count').textContent = visible;
    }
    status.textContent = words.length ? `${matches.size} of ${status.dataset.total} products` : original;
    empty.hidden = !words.length || matches.size > 0;
    content.hidden = !empty.hidden;
    updateCategory?.();
    for (const link of otherLinks) {
      const target = new URL(link.getAttribute('href'), location.href);
      if (query) target.searchParams.set('q', query); else target.searchParams.delete('q');
      link.href = target.href;
    }
  });
}

function enableCategorySearch(signal) {
  const input = document.getElementById('category-search');
  if (!input) return;
  const cards = [...document.querySelectorAll('.category-card')].map(card => ({
    card, name: fold(card.querySelector('h2').textContent), count: card.querySelector('.card-count'),
    products: [...card.querySelectorAll('[data-product]')].map(row => ({ row, name: fold(row.textContent) })),
  }));
  const empty = document.querySelector('.empty');
  const status = document.querySelector('.count');
  const productCount = n => n === 1 ? '1 product' : n + ' products';
  bindSearch(input, signal, words => {
    const ids = new Set();
    let categories = 0;
    for (const { card, name, count, products } of cards) {
      let visible = 0;
      for (const product of products) {
        product.row.hidden = !words.every(word => name.includes(word) || product.name.includes(word));
        if (!product.row.hidden) {
          visible++;
          ids.add(product.row.dataset.product);
        }
      }
      card.hidden = visible === 0;
      if (visible) categories++;
      count.textContent = productCount(visible);
    }
    status.textContent = (categories === 1 ? '1 category' : categories + ' categories') + ' · ' + productCount(ids.size);
    empty.hidden = words.length === 0 || ids.size > 0;
  });
}

function bindSearch(input, signal, filter) {
  function apply() {
    const query = input.value.trim();
    filter(fold(query).split(/\s+/).filter(Boolean), query);
  }
  function edit() {
    apply();
    const current = new URL(location.href);
    if (input.value.trim()) current.searchParams.set('q', input.value.trim());
    else current.searchParams.delete('q');
    try { history.replaceState(null, '', current); } catch { /* Local file previews can restrict history writes. */ }
  }
  function clear() {
    input.value = '';
    edit();
    input.focus();
  }
  input.closest('.search').hidden = false;
  input.value = new URL(location.href).searchParams.get('q') || '';
  apply();
  input.addEventListener('input', edit);
  document.getElementById('clear-search').addEventListener('click', clear);
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === '/' && !event.target.closest('input, textarea, select, [contenteditable]')) {
      event.preventDefault();
      input.focus();
    } else if (event.key === 'Escape' && document.activeElement === input) {
      event.preventDefault();
      clear();
    }
  }, { signal });
}

restoreBookmark();
restoreCategory();
window.addEventListener('hashchange', () => { restoreBookmark(); restoreCategory(); });
enableAppearance();
const menu = document.querySelector('.category-menu');
if (menu) {
  const small = matchMedia('(max-width: 48rem)');
  const adapt = () => { menu.open = !small.matches; };
  adapt();
  small.addEventListener('change', adapt);
}
enableSearch();
enableCategorySearch();
