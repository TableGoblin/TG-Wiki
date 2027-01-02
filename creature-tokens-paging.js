/* Creature token catalog preview (owner 2027-01-01): show the first 200 tiles, then "Show more" adds 200 at a time, so the page opens
   fast and searching is the quick way in. Preview only: the live catalog script (copied unchanged onto the page) still builds every
   matching tile and its own count; this script only hides the tiles past the limit and adds the count and the button below the grid.
   Search, filters and the legacy tick still cover every token: a new search or filter starts again at 200. */
(function () {
  'use strict';
  var STEP = 200;
  var grid = document.getElementById('grid');
  if (!grid) return;
  var limit = STEP;

  var bar = document.createElement('div');
  bar.className = 'tok-more';
  var note = document.createElement('p');
  note.className = 'hint';
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  var more = document.createElement('button');
  more.type = 'button';
  more.className = 'tbtn';
  bar.appendChild(note);
  bar.appendChild(more);
  grid.parentNode.insertBefore(bar, grid.nextSibling);

  function fmt(n) { return n.toLocaleString('en-US'); }
  function apply() {
    var tiles = grid.children, total = tiles.length, shown = Math.min(limit, total);
    for (var i = 0; i < total; i++) {
      var hide = i >= limit && tiles[i].getAttribute('aria-pressed') !== 'true';   // the open token's tile always stays
      if (hide !== tiles[i].hidden) tiles[i].hidden = hide;
    }
    bar.hidden = total <= STEP && total === shown;
    note.textContent = total ? 'Showing ' + fmt(shown) + ' of ' + fmt(total) + (total === 1 ? ' token' : ' tokens') : '';
    var left = total - shown;
    more.hidden = left <= 0;
    more.textContent = 'Show ' + fmt(Math.min(STEP, left)) + ' more';
  }

  more.addEventListener('click', function () {
    var first = grid.children[limit];
    limit += STEP;
    apply();
    if (first) { var f = first.querySelector('img') ? first : null; if (f) f.focus({preventScroll: true}); }
  });
  // a new search or filter starts at the first 200 again (opening a token does not)
  function reset() { limit = STEP; }
  ['q', 'lvMin', 'lvMax'].forEach(function (id) { var el = document.getElementById(id); if (el) el.addEventListener('input', reset, true); });
  ['sys', 'legacy'].forEach(function (id) { var el = document.getElementById(id); if (el) el.addEventListener('change', reset, true); });
  ['types', 'reset'].forEach(function (id) { var el = document.getElementById(id); if (el) el.addEventListener('click', reset, true); });

  new MutationObserver(apply).observe(grid, {childList: true});
  apply();
})();
