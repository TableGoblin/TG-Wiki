// Owner 2026-12-01: the site tools' opt-in for legacy (OGL) content. Each tool offers ORC content by default; its "Include legacy (OGL) ..."
// tick loads a separate data file (only then, so the default download stays small) and the tick is remembered per viewer in this browser.
(function () {
  "use strict";
  var waiting = {};
  window.TGLegacy = {
    // Was the tick on last time (per tool)? Storage blocked or empty -> off.
    on: function (tool) { try { return localStorage.getItem("tg-legacy-" + tool) === "1"; } catch (e) { return false; } },
    remember: function (tool, on) { try { localStorage.setItem("tg-legacy-" + tool, on ? "1" : "0"); } catch (e) { /* storage blocked */ } },
    // Load a legacy data file once; done(data) gets window[global], or null when it couldn't be loaded (try again later).
    load: function (src, global, done) {
      if (window[global]) { done(window[global]); return; }
      if (waiting[src]) { waiting[src].push(done); return; }
      waiting[src] = [done];
      var s = document.createElement("script");
      function finish(ok) {
        var cbs = waiting[src] || [];
        waiting[src] = null;
        if (!ok && s.parentNode) s.parentNode.removeChild(s);
        cbs.forEach(function (f) { f(ok ? window[global] || null : null); });
      }
      s.src = src; s.async = true;
      s.onload = function () { finish(true); };
      s.onerror = function () { finish(false); };
      document.head.appendChild(s);
    },
    TAG: " (legacy)"
  };
})();
