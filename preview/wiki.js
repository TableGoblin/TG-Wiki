/* Table Goblin handbook (preview, D6850): every "More details and every option" link opens the Commands page named once, on
   <body data-cmd-page> -- switch that one value (tools/preview_wiki_page.py CMD_PAGE) to commands.html when the previews go live.
   preview.js runs the theme and the header; commands.js the topics, the sticky sidebar and the Jump to button. */
(function () {
  'use strict';
  var page = document.body.getAttribute('data-cmd-page');
  if (page) {
    document.querySelectorAll('a[data-cmd]').forEach(function (a) {
      var anchor = a.getAttribute('data-cmd');
      a.setAttribute('href', page + (anchor ? '#' + anchor : ''));
    });
  }

  // An in-page link opens a closed topic first, then jumps straight there (a page this long is no place for a smooth scroll).
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var id = decodeURIComponent(a.getAttribute('href').slice(1));
    var target = id && document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    var det = target.matches('details.root') ? target : target.closest('details.root');
    if (det && !det.open) det.open = true;
    if (history.pushState) history.pushState(null, '', '#' + id); else location.hash = id;
    target.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
})();
