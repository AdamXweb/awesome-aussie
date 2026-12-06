// Apply the saved colour scheme before the first paint.
try {
  const saved = localStorage.getItem('awesome-aussie-appearance');
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.appearance = saved;
} catch {
  // Browsing without persistent storage still follows the system appearance.
}
