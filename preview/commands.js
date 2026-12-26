/* Table Goblin commands page (preview, D6653): open a group when it is jumped to, the sticky sidebar / Jump to button once the quick
   navigation is scrolled past, the current group marked in the navigation, and the filter (preview.js) opening the groups it matches. */
(function () {
  'use strict';
  var body = document.body;
  var roots = Array.prototype.slice.call(document.querySelectorAll('details.root'));
  var jump = document.querySelector('.cmd-jump');

  // ---- a jump opens its group (and the group a worked example sits in) ----
  function openFor(hash, scroll) {
    if (!hash || hash.length < 2) return;
    var el = document.getElementById(decodeURIComponent(hash.slice(1)));
    var det = el && (el.matches('details.root') ? el : el.closest('details.root'));
    if (det && !det.open) det.open = true;
    if (el && scroll) el.scrollIntoView({ behavior: 'instant' });          // the page loaded with the hash: the browser scrolled before the group opened
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a) return;
    openFor(a.getAttribute('href'));
    if (jump && jump.contains(a)) jump.open = false;
  });
  window.addEventListener('hashchange', function () { openFor(location.hash); });
  openFor(location.hash);
  window.addEventListener('load', function () { setTimeout(function () { openFor(location.hash, true); window.dispatchEvent(new Event('scroll')); }, 60); });   // after the browser's own scroll
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && jump && jump.open) { jump.open = false; jump.querySelector('summary').focus(); }
  });

  // ---- past the quick navigation: the sidebar (wide screens) or the Jump to button (narrow ones) ----
  var quick = document.getElementById('quick-nav');
  if (quick) {
    var past = function () { body.classList.toggle('qn-past', quick.getBoundingClientRect().bottom < 0); };
    window.addEventListener('scroll', past, { passive: true });
    window.addEventListener('resize', past);
    past();
  }

  // ---- the group on screen is marked in every navigation list ----
  if ('IntersectionObserver' in window) {
    var mark = function (id) {
      document.querySelectorAll('.qn-links a').forEach(function (a) {
        if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    };
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) mark(en.target.id); });
    }, { rootMargin: '-160px 0px -60% 0px' });
    roots.forEach(function (r) { seen.observe(r); });
  }

  // ---- the filter: matching groups open while it is in use, then go back to how they were; empty bands hide ----
  var q = document.getElementById('cmd-q');
  var onlyBtn = document.getElementById('cmd-btn');
  function sync() {
    var active = (q && q.value.trim()) || (onlyBtn && onlyBtn.checked);
    roots.forEach(function (r) {
      if (active) r.open = !r.hidden;
      else r.open = r.getAttribute('data-default') === 'open';
    });
    document.querySelectorAll('.cmd-group').forEach(function (g) {
      g.hidden = !g.querySelector('details.root:not([hidden])');
    });
  }
  if (q) { q.addEventListener('input', sync); }
  if (onlyBtn) { onlyBtn.addEventListener('change', sync); }
})();
