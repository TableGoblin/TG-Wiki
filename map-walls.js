/* Map prep: wall pieces between snap points (the bot's map_edges.py and map_uvtt.py, mirrored step for step).
   Snap points are whole numbers in half-square units from the map's top-left corner: square (c, r) spans [2(c-1), 2c] x [2(r-1), 2r] --
   its 4 corners, 4 side midpoints and its center. A piece is [x1, y1, x2, y2] with the smaller end first; a lever is a point.
   Pure functions only (no page state), so tests/test_map_edges_uvtt_step15_uvtt_fixtures.py runs them in a headless browser against the
   Python reference. Universal VTT is an open map format (.dd2vtt, .uvtt, .df2vtt). */
(function () {
  "use strict";
  var MIGRATION_LINK_BASE = 1000000;
  var RETIRED_WALLS = { "wall": ["wall", "solid"], "wall-stone": ["wall-stone", "solid-stone"] };
  var RETIRED_FEATURES = ["door", "door-open", "door-locked", "window", "window-open", "window-locked"];
  var RETIRED_POINTS = ["lever", "lever-down"];
  var CLOSEDNESS = { "door-locked": 6, "door": 5, "window-locked": 4, "window": 3, "door-open": 1, "window-open": 0 };

  function key(p, q) {
    var a = [p[0], p[1]], b = [q[0], q[1]];
    return (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])) ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]];
  }
  function keyId(k) { return k.join(","); }
  function sideSegment(c, r, side) {
    var x0 = 2 * (c - 1), y0 = 2 * (r - 1);
    if (side === "n") return [x0, y0, x0 + 2, y0];
    if (side === "s") return [x0, y0 + 2, x0 + 2, y0 + 2];
    if (side === "w") return [x0, y0, x0, y0 + 2];
    return [x0 + 2, y0, x0 + 2, y0 + 2];
  }
  function splitSides(k) {
    var x1 = k[0], y1 = k[1], x2 = k[2], y2 = k[3], cuts, out = [], i, v;
    if (x1 === x2 && x1 % 2 === 0 && y1 !== y2) {
      cuts = [y1]; for (v = y1 + 1; v < y2; v++) if (v % 2 === 0) cuts.push(v); cuts.push(y2);
      for (i = 0; i + 1 < cuts.length; i++) out.push([x1, cuts[i], x1, cuts[i + 1]]);
      return out;
    }
    if (y1 === y2 && y1 % 2 === 0 && x1 !== x2) {
      cuts = [x1]; for (v = x1 + 1; v < x2; v++) if (v % 2 === 0) cuts.push(v); cuts.push(x2);
      for (i = 0; i + 1 < cuts.length; i++) out.push([cuts[i], y1, cuts[i + 1], y1]);
      return out;
    }
    return [k.slice()];
  }
  function layersOf(kind) { return String(kind || "").split("+").filter(Boolean); }
  function retiredLayer(kind) {
    var ls = layersOf(kind);
    for (var i = 0; i < ls.length; i++) if (RETIRED_WALLS[ls[i]] || RETIRED_FEATURES.indexOf(ls[i]) >= 0 || RETIRED_POINTS.indexOf(ls[i]) >= 0) return ls[i];
    return null;
  }
  /* map_edges.convert_squares: cells {"c,r": "kind+kind"} -> {cells, segments: [[x1,y1,x2,y2,kind,link]], report} */
  function convertSquares(cells, columns, rows, linkBase) {
    var link = linkBase == null ? MIGRATION_LINK_BASE : linkBase;
    var ids = Object.keys(cells).map(function (id) { var p = id.split(","); return [+p[0], +p[1]]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var walls = {};
    ids.forEach(function (c) { if (layersOf(cells[c[0] + "," + c[1]]).some(function (l) { return RETIRED_WALLS[l]; })) walls[c[0] + "," + c[1]] = true; });
    var out = {}, segs = {}, order = [], links = {};
    var report = { walls: 0, doors: 0, windows: 0, levers: 0, solid: 0, pieces: 0, links: 0 };
    var step = [["n", 0, -1], ["e", 1, 0], ["s", 0, 1], ["w", -1, 0]];
    function inside(c, r) { return (columns == null || (c >= 1 && c <= columns)) && (rows == null || (r >= 1 && r <= rows)); }
    function put(k, kind, lk) { var id = keyId(k); if (!(id in segs)) order.push(id); segs[id] = [k[0], k[1], k[2], k[3], kind, lk || 0]; }
    ids.forEach(function (cell) {
      var col = cell[0], row = cell[1], id = col + "," + row, kind = cells[id], old = retiredLayer(kind);
      if (!old) { out[id] = kind; return; }
      var rest = layersOf(kind).filter(function (l) { return l !== old; });
      if (RETIRED_WALLS[old]) {
        report.walls++; report.solid++;
        step.forEach(function (s) {
          var nb = (col + s[1]) + "," + (row + s[2]);
          if (walls[nb] || !inside(col + s[1], row + s[2])) return;
          put(sideSegment(col, row, s[0]), RETIRED_WALLS[old][0], 0);
        });
        out[id] = [RETIRED_WALLS[old][1]].concat(rest).join("+");
        return;
      }
      if (RETIRED_POINTS.indexOf(old) >= 0) {
        report.levers++;
        put([2 * col - 1, 2 * row - 1, 2 * col - 1, 2 * row - 1], old, 0);
        if (rest.length) out[id] = rest.join("+");
        return;
      }
      report[old.indexOf("door") === 0 ? "doors" : "windows"]++;
      var family = old.split("-")[0], mine = null;
      [[col - 1, row], [col, row - 1], [col + 1, row], [col, row + 1]].forEach(function (nb) {
        var got = links[nb[0] + "," + nb[1]]; if (!mine && got && got[0] === family) mine = got;
      });
      if (!mine) { link++; report.links++; mine = [family, link]; }
      links[id] = mine;
      step.forEach(function (s) {
        if (walls[(col + s[1]) + "," + (row + s[2])] || !inside(col + s[1], row + s[2])) return;
        var k = sideSegment(col, row, s[0]), have = segs[keyId(k)];
        if (!have || (CLOSEDNESS[old] || 0) > (CLOSEDNESS[have[4]] || 0)) put(k, old, mine[1]);
      });
      if (rest.length) out[id] = rest.join("+");
    });
    report.pieces = order.length;
    return { cells: out, segments: order.map(function (id) { return segs[id]; }), report: report };
  }

  /* map_uvtt.snap_piece */
  var AXIS_DEGREES = 2, LINE_SNAP = 0.2;
  function rh(v) { return Math.floor(v + 0.5); }
  function snapPiece(a, b) {
    var x1 = a[0], y1 = a[1], x2 = b[0], y2 = b[1], dx = x2 - x1, dy = y2 - y1, p, q;
    if (dx === 0 && dy === 0) return null;
    var angle = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI) % 180;
    var horizontal = Math.min(angle, 180 - angle) <= AXIS_DEGREES, vertical = Math.abs(angle - 90) <= AXIS_DEGREES;
    if (horizontal) {
      var y = (y1 + y2) / 2;
      if (Math.abs(y - Math.round(y)) <= LINE_SNAP) {
        var gy = 2 * Math.round(y); p = [rh(2 * x1), gy]; q = [rh(2 * x2), gy];
        return (p[0] === q[0] && p[1] === q[1]) ? null : key(p, q);
      }
    }
    if (vertical) {
      var x = (x1 + x2) / 2;
      if (Math.abs(x - Math.round(x)) <= LINE_SNAP) {
        var gx = 2 * Math.round(x); p = [gx, rh(2 * y1)]; q = [gx, rh(2 * y2)];
        return (p[0] === q[0] && p[1] === q[1]) ? null : key(p, q);
      }
    }
    p = [rh(2 * x1), rh(2 * y1)]; q = [rh(2 * x2), rh(2 * y2)];
    return (p[0] === q[0] && p[1] === q[1]) ? null : key(p, q);
  }
  function pointInPolygon(x, y, poly) {
    var inside = false;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  function brightness(hex) {
    var t = String(hex || "").replace(/^#/, ""); if (t.length === 8) t = t.slice(2); if (t.length < 6) return null;
    var r = parseInt(t.slice(0, 2), 16), g = parseInt(t.slice(2, 4), 16), b = parseInt(t.slice(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
    var l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return l > 0.66 ? "bright" : l > 0.33 ? "dim" : "dark";
  }
  /* map_uvtt.snap: data (parsed file) -> {columns, rows, segments: [[x1,y1,x2,y2,kind]], cells: {"c,r": kind}, ambient, report} */
  function uvttSnap(data, opts) {
    opts = opts || {};
    var outlines = opts.outlines !== false, lights = !!opts.lights;
    var res = data.resolution || {}, size = res.map_size || {}, org = res.map_origin || {};
    var ox = +(org.x || 0), oy = +(org.y || 0);
    var columns = Math.round(+(size.x || 0)), rows = Math.round(+(size.y || 0));
    var report = { pieces: 0, moved_max: 0, doors: 0, outlines_solid: 0, outlines_screen: 0, lights: 0 };
    var segs = {}, cells = {};
    function pt(p) { return [+(p.x || 0) - ox, +(p.y || 0) - oy]; }
    function within(k) { return [0, 1, 2, 3].every(function (i) { return k[i] >= 0 && k[i] <= 2 * (i % 2 ? rows : columns); }); }
    function add(k, kind) { splitSides(k).forEach(function (p) { if (within(p)) segs[keyId(p)] = [p[0], p[1], p[2], p[3], kind]; }); }
    function moved(a, k) {
      var best = Math.min(Math.hypot(a[0] - k[0] / 2, a[1] - k[1] / 2), Math.hypot(a[0] - k[2] / 2, a[1] - k[3] / 2));
      report.moved_max = Math.max(report.moved_max, Math.round(best * 1000) / 1000);
    }
    (data.line_of_sight || []).forEach(function (line) {
      var pts = (line || []).map(pt);
      for (var i = 0; i + 1 < pts.length; i++) { var k = snapPiece(pts[i], pts[i + 1]); if (k) { moved(pts[i], k); add(k, "wall"); } }
    });
    if (outlines) (data.objects_line_of_sight || []).forEach(function (poly) {
      var pts = (poly || []).map(pt); if (pts.length < 2) return;
      var closed = (pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) ? pts.slice(0, -1) : pts;
      var inside = [];
      if (closed.length >= 3) {
        var xs = closed.map(function (p) { return p[0]; }), ys = closed.map(function (p) { return p[1]; });
        for (var c = Math.max(1, Math.floor(Math.min.apply(null, xs)) + 1); c <= Math.min(columns, Math.floor(Math.max.apply(null, xs)) + 1); c++)
          for (var r = Math.max(1, Math.floor(Math.min.apply(null, ys)) + 1); r <= Math.min(rows, Math.floor(Math.max.apply(null, ys)) + 1); r++)
            if (pointInPolygon(c - 0.5, r - 0.5, closed)) inside.push([c, r]);
      }
      var kind = inside.length ? "wall" : "screen";
      report[inside.length ? "outlines_solid" : "outlines_screen"]++;
      inside.forEach(function (cr) { cells[cr[0] + "," + cr[1]] = "solid"; });
      var ring = closed.length >= 3 ? closed.concat([closed[0]]) : closed;
      for (var i = 0; i + 1 < ring.length; i++) { var k = snapPiece(ring[i], ring[i + 1]); if (k) add(k, kind); }
    });
    (data.portals || []).forEach(function (portal) {
      var b = portal.bounds || []; if (b.length < 2) return;
      var k = snapPiece(pt(b[0]), pt(b[b.length - 1])); if (!k) return;
      report.doors++; add(k, portal.closed === false ? "door-open" : "door");
    });
    if (lights) (data.lights || []).forEach(function (light) {
      var p = pt(light.position || {}), c = Math.floor(p[0]) + 1, r = Math.floor(p[1]) + 1;
      if (c < 1 || r < 1 || c > columns || r > rows) return;
      var feet = +(light.range || 0) * 5;
      cells[c + "," + r] = Math.abs(feet - 20) <= Math.abs(feet - 60) ? "light-torch" : "light-lamp"; report.lights++;
    });
    var list = Object.keys(segs).map(function (id) { return segs[id]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]; });
    report.pieces = list.length;
    return { columns: columns, rows: rows, segments: list, cells: cells, ambient: brightness((data.environment || {}).ambient_light), report: report };
  }

  /* map_uvtt.crop */
  function clip(k, lx, ly, hx, hy) {
    var x1 = k[0], y1 = k[1], x2 = k[2], y2 = k[3], dx = x2 - x1, dy = y2 - y1, t0 = 0, t1 = 1;
    var tests = [[-dx, x1 - lx], [dx, hx - x1], [-dy, y1 - ly], [dy, hy - y1]];
    for (var i = 0; i < 4; i++) {
      var p = tests[i][0], q = tests[i][1];
      if (p === 0) { if (q < 0) return null; continue; }
      var r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    }
    if (t0 > t1) return null;
    var a = t0 > 0 ? [rh(x1 + t0 * dx), rh(y1 + t0 * dy)] : [x1, y1];
    var b = t1 < 1 ? [rh(x1 + t1 * dx), rh(y1 + t1 * dy)] : [x2, y2];
    if (a[0] === b[0] && a[1] === b[1] && !(k[0] === k[2] && k[1] === k[3])) return null;
    return [a[0], a[1], b[0], b[1]];
  }
  function cropTo(result, col0, row0, columns, rows) {
    var lx = 2 * (col0 - 1), ly = 2 * (row0 - 1), hx = lx + 2 * columns, hy = ly + 2 * rows, segs = {}, cells = {};
    result.segments.forEach(function (s) {
      var c = clip(s, lx, ly, hx, hy); if (!c) return;
      splitSides(key([c[0] - lx, c[1] - ly], [c[2] - lx, c[3] - ly])).forEach(function (p) { segs[keyId(p)] = [p[0], p[1], p[2], p[3]].concat(s.slice(4)); });
    });
    Object.keys(result.cells).forEach(function (id) {
      var p = id.split(","), c = +p[0], r = +p[1];
      if (c >= col0 && c < col0 + columns && r >= row0 && r < row0 + rows) cells[(c - col0 + 1) + "," + (r - row0 + 1)] = result.cells[id];
    });
    var list = Object.keys(segs).map(function (id) { return segs[id]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]; });
    var out = {}; Object.keys(result).forEach(function (k2) { out[k2] = result[k2]; });
    out.columns = columns; out.rows = rows; out.segments = list; out.cells = cells;
    return out;
  }

  /* map_uvtt.build: a Universal VTT file from wall pieces [[x1,y1,x2,y2,kind,...]] and cells. `edge` is DATA.edgeTypes by key. */
  function uvttWrite(columns, rows, segments, cells, edge, opts) {
    opts = opts || {};
    var los = [], portals = [], lights = [];
    (segments || []).forEach(function (s) {
      var e = edge[s[4]] || { blocksMove: true, blocksSight: true }, x1 = s[0] / 2, y1 = s[1] / 2, x2 = s[2] / 2, y2 = s[3] / 2;
      if (e.point) return;
      if ((e.family === "door" || e.family === "window") && s[4] !== "door-secret")
        portals.push({ position: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, bounds: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
                       rotation: Math.atan2(y2 - y1, x2 - x1), closed: e.state !== "open", freestanding: false });
      else if (e.blocksSight || e.blocksMove || s[4] === "door-secret") los.push([{ x: x1, y: y1 }, { x: x2, y: y2 }]);
    });
    Object.keys(cells || {}).forEach(function (id) {
      var p = id.split(","); layersOf(cells[id]).forEach(function (l) {
        if (l === "light-torch" || l === "light-lamp") lights.push({ position: { x: +p[0] - 0.5, y: +p[1] - 0.5 }, range: l === "light-torch" ? 4 : 12,
                                                                    intensity: 1, color: "ffffffff", shadows: true });
      });
    });
    var amb = { bright: "ffffffff", dim: "ff808080", dark: "ff202020" }[opts.ambient] || "ffffffff";
    return { format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: columns, y: rows }, pixels_per_grid: opts.pixelsPerGrid || 70 },
             line_of_sight: los, objects_line_of_sight: [], portals: portals,
             environment: { baked_lighting: true, ambient_light: amb }, lights: lights, image: opts.image || "" };
  }

  /* D3188 (owner 2026-11-29): a square's 9 snap points by name, as map_edges.SNAP_POINTS -- [code, dx, dy, name], offsets in half units from
     the square's top-left corner; pointLabel mirrors map_edges.point_label (the square is the lower-right one on a border). */
  var SNAP_POINTS = [["tl", 0, 0, "top-left"], ["tc", 1, 0, "top-center"], ["tr", 2, 0, "top-right"], ["l", 0, 1, "left"], ["c", 1, 1, "center"],
                     ["r", 2, 1, "right"], ["ll", 0, 2, "lower-left"], ["lc", 1, 2, "lower-center"], ["lr", 2, 2, "lower-right"]];
  function colLetter(n) { var s = ""; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  function pointWhere(x, y) {
    var col = Math.max(1, Math.floor(x / 2) + 1), row = Math.max(1, Math.floor(y / 2) + 1), dx = x - 2 * (col - 1), dy = y - 2 * (row - 1);
    for (var i = 0; i < SNAP_POINTS.length; i++) if (SNAP_POINTS[i][1] === dx && SNAP_POINTS[i][2] === dy) return [colLetter(col) + row, SNAP_POINTS[i]];
    return [colLetter(col) + row, SNAP_POINTS[4]];
  }
  function pointLabel(x, y) { var w = pointWhere(x, y); return w[0] + " " + w[1][3]; }
  function pointCode(x, y) { var w = pointWhere(x, y); return w[0] + " " + w[1][0]; }
  /* The Map prep page's Draw tool: snap points clicked one after another, nothing stored until the chain is finished. add() refuses the
     same point twice in a row (a double-click); pieces() is a key from each point to the next, as cogs.maps.line_pieces. */
  function drawChain() {
    var pts = [];
    return {
      points: function () { return pts.map(function (p) { return [p[0], p[1]]; }); },
      size: function () { return pts.length; },
      last: function () { return pts.length ? [pts[pts.length - 1][0], pts[pts.length - 1][1]] : null; },
      add: function (p) {
        var l = pts[pts.length - 1];
        if (l && l[0] === p[0] && l[1] === p[1]) return false;
        pts.push([p[0], p[1]]); return true;
      },
      undo: function () { return pts.pop() || null; },
      clear: function () { pts = []; },
      pieces: function () { var out = []; for (var i = 0; i + 1 < pts.length; i++) out.push(key(pts[i], pts[i + 1])); return out; },
      text: function () { return pts.map(function (p) { return pointCode(p[0], p[1]); }).join(" to "); }
    };
  }

  window.TGWalls = { key: key, sideSegment: sideSegment, splitSides: splitSides, retiredLayer: retiredLayer, convertSquares: convertSquares,
                     snapPiece: snapPiece, uvttSnap: uvttSnap, cropTo: cropTo, uvttWrite: uvttWrite, MIGRATION_LINK_BASE: MIGRATION_LINK_BASE,
                     SNAP_POINTS: SNAP_POINTS, pointLabel: pointLabel, pointCode: pointCode, drawChain: drawChain };
})();
