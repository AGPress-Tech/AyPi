// Theme is initialized before styles and can change without discarding a draft.
(() => {
  const applyTheme = requested => {
    const theme = requested === 'bluearchive' ? 'bluearchive' : 'standard';
    document.documentElement.dataset.moduleTheme = theme;
    const url = new URL(window.location.href);
    url.searchParams.set('theme', theme);
    window.history.replaceState(window.history.state, '', url);
  };
  applyTheme(new URLSearchParams(window.location.search).get('theme'));
  const { ipcRenderer } = require('electron');
  const onTheme = (_event, theme) => applyTheme(theme);
  ipcRenderer.on('engineering-theme-changed', onTheme);
  window.addEventListener('unload', () => ipcRenderer.removeListener('engineering-theme-changed', onTheme), { once: true });
})();
