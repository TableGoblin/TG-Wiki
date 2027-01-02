/* Table Goblin site script (every page): theme toggle, header dropdowns, old addresses, the two latest-updates lists, the command
   filter. No build step. */
(function () {
  'use strict';

  // ---- an address made for the old pages still lands: an id that moved is listed on its new element's data-old-ids ----
  (function () {
    var id = decodeURIComponent((location.hash || '').slice(1));
    if (!id || document.getElementById(id)) return;
    var moved = document.querySelectorAll('[data-old-ids]');
    for (var i = 0; i < moved.length; i++) {
      if ((' ' + moved[i].getAttribute('data-old-ids') + ' ').indexOf(' ' + id + ' ') !== -1 && moved[i].id) {
        if (history.replaceState) history.replaceState(null, '', '#' + moved[i].id); else location.hash = moved[i].id;
        moved[i].scrollIntoView();
        return;
      }
    }
  })();
  var root = document.documentElement;
  var KEY = 'tg-theme';

  // ---- theme: follows the system until the visitor picks one; the pick is remembered ----
  function systemDark() { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function current() { return root.getAttribute('data-theme') || (systemDark() ? 'dark' : 'light'); }
  function label(btn) {                          // the name says the mode now on and the one a press switches to
    var now = current(), next = now === 'dark' ? 'light' : 'dark';
    btn.setAttribute('aria-label', 'Color theme: ' + now + '. Switch to ' + next);
    btn.setAttribute('title', 'Switch to ' + next + ' mode');
  }
  document.querySelectorAll('.theme-btn').forEach(function (btn) {
    label(btn);
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: still switches for this visit */ }
      document.querySelectorAll('.theme-btn').forEach(label);
    });
  });

  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var relabel = function () { document.querySelectorAll('.theme-btn').forEach(label); };
    if (mq.addEventListener) mq.addEventListener('change', relabel); else if (mq.addListener) mq.addListener(relabel);
  }

  // ---- header: dropdowns (click or keyboard; Escape closes) and the mobile menu ----
  var drops = Array.prototype.slice.call(document.querySelectorAll('.nav-drop'));
  function closeAll(except) {
    drops.forEach(function (d) {
      if (d === except) return;
      d.classList.remove('open');
      var b = d.querySelector('button'); if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  drops.forEach(function (d) {
    var b = d.querySelector('button');
    b.addEventListener('click', function () {
      var open = !d.classList.contains('open');
      closeAll(d);
      d.classList.toggle('open', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.nav-drop')) closeAll(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = document.querySelector('.nav-drop.open');
    closeAll();
    if (open) open.querySelector('button').focus();
  });
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', function () {
      var open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // ---- latest updates: the three newest entries of each change log, read from the pages themselves (text only) ----
  var UPSTREAM = ['F', 'oundry'].join('');   // the module's host name, kept out of the page text
  function vttWords(s) { return s.split(UPSTREAM + ' VTT').join('your VTT').split(UPSTREAM).join('VTT'); }
  function fill(list) {
    var url = list.getAttribute('data-log');
    fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var heads = Array.prototype.slice.call(doc.querySelectorAll('h3.new-date'), 0, 3);
      if (!heads.length) throw new Error('none');
      list.textContent = '';
      heads.forEach(function (h) {
        var ver = h.querySelector('.new-ver');
        var verText = ver ? ver.textContent.trim() : '';
        var site = ver && ver.classList.contains('new-ver-site');
        var count = h.querySelector('.new-count');
        var when = h.textContent.replace(verText, '').replace(count ? count.textContent : '', '').replace(/\s*·\s*$/, '').trim();
        var ul = h.nextElementSibling;                  // the entry's list, or the block that holds it (the Change Log's .cl-changes)
        if (ul && ul.tagName !== 'UL') ul = ul.querySelector('ul');
        var items = ul ? ul.querySelectorAll(':scope > li') : [];
        var titles = Array.prototype.slice.call(items, 0, 3).map(function (li) {
          var s = li.querySelector('strong');
          var t = s ? s.textContent : (li.textContent.trim().split(/(?<=\.)\s/)[0] || '');
          t = t.replace(/^[^\w"'(]+/, '').replace(/[.:]\s*$/, '').trim();
          if (t.length > 90) t = t.slice(0, 87).replace(/\s+\S*$/, '') + '...';
          return vttWords(t);
        }).filter(Boolean);
        var li = document.createElement('li'); li.className = 'entry';
        var top = document.createElement('div'); top.className = 'entry-top';
        var pill = document.createElement('span'); pill.className = 'ver' + (site ? ' site' : '');
        pill.textContent = site ? 'Website' : (/^\d/.test(verText) ? 'v' + verText : verText);
        var date = document.createElement('span'); date.className = 'when'; date.textContent = when;
        top.appendChild(pill); top.appendChild(date); li.appendChild(top);
        var p = document.createElement('p');
        titles.forEach(function (t, i) { if (i) p.appendChild(document.createTextNode('; ')); var b = document.createElement('b'); b.textContent = t; p.appendChild(b); });
        var more = items.length - titles.length;
        if (more > 0) p.appendChild(document.createTextNode(' and ' + more + ' more'));
        li.appendChild(p); list.appendChild(li);
      });
    }).catch(function () {
      list.innerHTML = '';
      var li = document.createElement('li'); li.className = 'entry';
      var a = document.createElement('a'); a.href = url; a.textContent = 'Open the full change log';
      li.appendChild(document.createTextNode('The latest entries could not load here. ')); li.appendChild(a);
      list.appendChild(li);
    });
  }
  document.querySelectorAll('[data-log]').forEach(fill);

  // ---- usage counts (the same public stats.json the live home page reads); stays hidden on any failure ----
  var usage = document.getElementById('usage');
  if (usage) {
    fetch('https://storage.googleapis.com/tablegoblin-public-stats-80200350949/stats.json')
      .then(function (r) { if (!r.ok) throw new Error('no stats'); return r.json(); })
      .then(function (d) {
        function part(n, one, many) { return typeof n === 'number' && n > 0 ? n.toLocaleString() + ' ' + (n === 1 ? one : many) : ''; }
        var bits = [part(d.servers, 'server', 'servers'), part(d.campaigns, 'campaign', 'campaigns'), part(d.characters, 'character', 'characters')].filter(Boolean);
        if (!bits.length) return;
        usage.textContent = 'In play on ' + bits.join(', ');
        usage.hidden = false;
      })
      .catch(function () { /* nothing shown */ });
  }

  // ---- commands page: filter by text, or only commands that also have a button ----
  var q = document.getElementById('cmd-q');
  var onlyBtn = document.getElementById('cmd-btn');
  if (q) {
    var items = Array.prototype.slice.call(document.querySelectorAll('.cmd-item'));
    var count = document.getElementById('cmd-count');
    var apply = function () {
      var words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      var shown = 0;
      items.forEach(function (it) {
        var text = it.getAttribute('data-search');
        var ok = words.every(function (w) { return text.indexOf(w) !== -1; }) && (!onlyBtn.checked || it.hasAttribute('data-button'));
        it.hidden = !ok; if (ok) shown++;
      });
      document.querySelectorAll('.root').forEach(function (sec) {
        sec.hidden = !sec.querySelector('.cmd-item:not([hidden])');
      });
      count.textContent = shown + ' of ' + items.length + ' commands';
    };
    q.addEventListener('input', apply); onlyBtn.addEventListener('change', apply); apply();
  }
})();
