// Switches between the two tools using the URL hash (#split, #risk) so each view has a shareable link.
{
  const views = { split: 'view-split', risk: 'view-risk' };
  function show() {
    const key = location.hash.slice(1) in views ? location.hash.slice(1) : 'split';
    for (const k in views) {
      const on = k === key;
      document.getElementById(views[k]).hidden = !on;
      const tab = document.getElementById('tab-' + k);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.classList.toggle('on', on);
    }
  }
  window.addEventListener('hashchange', show);
  show();
}
