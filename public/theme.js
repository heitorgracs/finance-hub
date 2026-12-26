// Before the first paint, so the page never flashes in the other theme
try {
  document.documentElement.setAttribute('data-theme', localStorage.getItem('fh_theme') || 'dark');
} catch (e) {}
