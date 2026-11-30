// Applies the saved light/dark theme before the page paints (no flash).
(function () {
  var t = null; try { t = localStorage.getItem('eiot.theme'); } catch (e) {}
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#f4f6f9' : '#0b1520');
})();
