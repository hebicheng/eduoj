/* EduOJ shared behaviors. Requires Lucide loaded before this file. */
(function () {
  function icons() {
    if (window.lucide && window.lucide.createIcons) {
      window.lucide.createIcons({ attrs: { 'stroke-width': 2 } });
    }
  }
  document.addEventListener('DOMContentLoaded', icons);
  window.ojIcons = icons;

  // generic [data-toggle="active"] groups (tabs, segmented, filter pills)
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-group]');
    if (!btn) return;
    var group = btn.getAttribute('data-group');
    document.querySelectorAll('[data-group="' + group + '"]').forEach(function (el) {
      el.classList.remove('active');
    });
    btn.classList.add('active');
    // optional panel switching: data-panel -> show #panel-<value>
    var panel = btn.getAttribute('data-panel');
    if (panel) {
      var scope = btn.getAttribute('data-scope') || 'body';
      document.querySelectorAll((scope === 'body' ? '' : scope + ' ') + '[data-panel-id]').forEach(function (p) {
        p.style.display = (p.getAttribute('data-panel-id') === panel) ? '' : 'none';
      });
    }
  });

  // toggle switches
  document.addEventListener('click', function (e) {
    var sw = e.target.closest('.switch');
    if (sw) sw.classList.toggle('on');
  });
})();
