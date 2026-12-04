// TheBearing.io — build version badge.
// RULE: bump TB_VERSION in the SAME commit as any site change, so the badge
// always tells you which build a page is serving. Shown bottom-left on every
// page (admin, partner, customer) as a tiny mono stamp; click to copy.
(function () {
  'use strict';
  window.TB_VERSION = 'v81ad';
  var BUILT = '2026-12-02';

  function inject() {
    if (document.getElementById('tb-version-badge')) return;
    var el = document.createElement('button');
    el.id = 'tb-version-badge';
    el.type = 'button';
    el.textContent = window.TB_VERSION;
    el.title = 'Build ' + window.TB_VERSION + ' · ' + BUILT + ' — click to copy';
    el.style.cssText = [
      'position:fixed', 'left:10px', 'bottom:8px', 'z-index:60',
      "font-family:'JetBrains Mono','Fragment Mono',ui-monospace,monospace",
      'font-size:.56rem', 'letter-spacing:.08em',
      'color:rgba(90,78,64,.55)', 'background:rgba(250,247,241,.72)',
      'border:1px solid rgba(80,60,30,.12)', 'border-radius:6px',
      'padding:2px 7px', 'cursor:pointer', 'line-height:1.4',
      'backdrop-filter:blur(4px)', '-webkit-backdrop-filter:blur(4px)',
      'opacity:.75', 'transition:opacity .15s'
    ].join(';');
    el.addEventListener('mouseenter', function () { el.style.opacity = '1'; });
    el.addEventListener('mouseleave', function () { el.style.opacity = '.75'; });
    el.addEventListener('click', function () {
      try { navigator.clipboard.writeText(window.TB_VERSION + ' · ' + location.pathname); } catch (_) {}
      el.textContent = 'copied';
      setTimeout(function () { el.textContent = window.TB_VERSION; }, 900);
    });
    document.body.appendChild(el);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();
