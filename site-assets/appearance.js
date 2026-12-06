// Apply the saved colour scheme before the first paint.
function applyAppearance(appearance) {
  document.documentElement.dataset.appearance = appearance;
  for (const theme of document.querySelectorAll('meta[name="theme-color"]')) {
    const scheme = theme.dataset.scheme;
    theme.media = appearance === 'system' ? `(prefers-color-scheme: ${scheme})` : (scheme === appearance ? 'all' : 'not all');
  }
}

try {
  const saved = localStorage.getItem('awesome-aussie-appearance');
  if (saved === 'dark' || saved === 'light') applyAppearance(saved);
} catch {
  // Browsing without persistent storage still follows the system appearance.
}
