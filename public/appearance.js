// Resolve saved appearance before first paint, including offline. External script
// allows the hosting CSP to reject arbitrary inline JavaScript.
(() => {
  let theme = 'system';
  try {
    const raw = localStorage.getItem('wardrobe-ui-settings-v1');
    const saved = raw && raw.length <= 4096 ? JSON.parse(raw) : null;
    if (saved?.schemaVersion === 1 && ['system', 'light', 'dark'].includes(saved.theme)) theme = saved.theme;
  } catch {}
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#171c19' : '#fcfbf6';
})();
