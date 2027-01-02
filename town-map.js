/* Table Goblin town map (window.TGTownMap): a street plan laid out from a town's seed, and a canvas drawing of it.

   TGTownMap.plan(seed, size, shops, opts) -> a street plan (data, not a picture): roads, blocks, building footprints, landmarks, fields,
   trees and where each shop stands. The plan is the saved form (data/town_map_plan.schema.json documents it, "format" and "version"
   fields included), so the bot can draw the same map from it later. The same seed, size and shop list always give the same plan:
   every draw comes from TGRandom (tg-random.js), forked off the seed; there is no Math.random and no clock. Coordinates are whole feet,
   north is up (negative y), the town square is at 0,0. Arithmetic is plain + - * / floor and sqrt, plus one sine table built once,
   so a port to another language gives the same numbers.

   The map never changes the shops: it reads each shop's kind, sub-category and wealth and gives it a building, numbered in the order
   the shops are listed (shop 1 is the first shop). The general store and inn go near the square, the stable by a main road toward the
   edge of town, richer shops closer to the center.

   TGTownMap.draw(ctx, plan, view, theme, opts) draws a plan; TGTownMap.THEMES holds every color, line width and font (one object per
   style), so a style is swapped by swapping the object. TGTownMap.render(plan, px, theme, opts) draws a whole-map picture on a fresh
   canvas (for the picture download and for print). No dependencies beyond TGRandom; ES5 syntax. Nothing is sent anywhere. */
(function (root) {
  "use strict";
  var FORMAT = "tg-town-map-plan", VERSION = 1, MAP_VERSION = 3;
  var TURN = 4096, QUARTER = 1024, SCALE = 65536;
  var K = TURN / 6.283185307179586;                  // angle units per radian
  var SIN = [];
  for (var k = 0; k <= TURN; k++) SIN.push(Math.round(Math.sin(2 * Math.PI * (k % TURN) / TURN) * SCALE));

  // ---------- numbers ----------
  function rnd(x) { return Math.floor(x + 0.5); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sinA(a) {
    var m = a - Math.floor(a / TURN) * TURN, i = Math.floor(m), f = m - i;
    return (SIN[i] + (SIN[i + 1] - SIN[i]) * f) / SCALE;
  }
  function cosA(a) { return sinA(a + QUARTER); }
  function polar(a, r) { return [r * cosA(a), r * sinA(a)]; }
  function pt(p) { return [rnd(p[0]), rnd(p[1])]; }
  function dist(p, q) { var dx = p[0] - q[0], dy = p[1] - q[1]; return Math.sqrt(dx * dx + dy * dy); }
  function centroid(poly) {
    var x = 0, y = 0;
    for (var i = 0; i < poly.length; i++) { x += poly[i][0]; y += poly[i][1]; }
    return [rnd(x / poly.length), rnd(y / poly.length)];
  }
  function bilinear(c, s, t) {                       // c: 4 corners inner-left, inner-right, outer-right, outer-left
    var a = [lerp(c[0][0], c[1][0], s), lerp(c[0][1], c[1][1], s)], b = [lerp(c[3][0], c[2][0], s), lerp(c[3][1], c[2][1], s)];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  }
  function quad(c, s0, s1, t0, t1) { return [pt(bilinear(c, s0, t0)), pt(bilinear(c, s1, t0)), pt(bilinear(c, s1, t1)), pt(bilinear(c, s0, t1))]; }
  function inside(poly, x, y) {
    var hit = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }

  function overlap(p, q) {                           // two convex polygons share more than an edge (separating axis test)
    var polys = [p, q];
    for (var w = 0; w < 2; w++) {
      var poly = polys[w];
      for (var i = 0; i < poly.length; i++) {
        var a = poly[i], b = poly[(i + 1) % poly.length], nx = a[1] - b[1], ny = b[0] - a[0], l = Math.sqrt(nx * nx + ny * ny);
        if (!l) continue;
        nx /= l; ny /= l;
        var min1 = Infinity, max1 = -Infinity, min2 = Infinity, max2 = -Infinity, k, d;
        for (k = 0; k < p.length; k++) { d = p[k][0] * nx + p[k][1] * ny; if (d < min1) min1 = d; if (d > max1) max1 = d; }
        for (k = 0; k < q.length; k++) { d = q[k][0] * nx + q[k][1] * ny; if (d < min2) min2 = d; if (d > max2) max2 = d; }
        if (max1 <= min2 + 1.5 || max2 <= min1 + 1.5) return false;
      }
    }
    return true;
  }

  // a block's own square frame: x along its inner edge, y outward, in feet from its middle (or from a given origin)
  function frame(b) {
    var c = b.c, l = dist(c[0], c[1]) || 1, tx = (c[1][0] - c[0][0]) / l, ty = (c[1][1] - c[0][1]) / l, nx = -ty, ny = tx;
    if ((c[3][0] - c[0][0]) * nx + (c[3][1] - c[0][1]) * ny < 0) { nx = -nx; ny = -ny; }
    var mid = bilinear(c, 0.5, 0.5);
    return { inner: [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2], mid: mid,
             at: function (x, y, o) { o = o || mid; return pt([o[0] + tx * x + nx * y, o[1] + ty * x + ny * y]); } };
  }

  // a quad's corners moved in from each side: ins = [in, right, out, left] feet for the sides c0-c1, c1-c2, c2-c3, c3-c0
  function insetQuad(c, ins) {
    var mid = [(c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4], lines = [];
    for (var k = 0; k < 4; k++) {
      var a = c[k], b = c[(k + 1) % 4], l = dist(a, b) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      if ((mid[0] - a[0]) * nx + (mid[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
      lines.push([[a[0] + nx * ins[k], a[1] + ny * ins[k]], [b[0] + nx * ins[k], b[1] + ny * ins[k]]]);
    }
    var out = [];
    for (k = 0; k < 4; k++) {                        // corner k is where side k-1 meets side k
      var p = lines[(k + 3) % 4], q = lines[k];
      var d1 = [p[1][0] - p[0][0], p[1][1] - p[0][1]], d2 = [q[1][0] - q[0][0], q[1][1] - q[0][1]], den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) < 1e-9) { out.push(q[0]); continue; }
      var t = ((q[0][0] - p[0][0]) * d2[1] - (q[0][1] - p[0][1]) * d2[0]) / den;
      out.push([p[0][0] + d1[0] * t, p[0][1] + d1[1] * t]);
    }
    return out;
  }
  function rotate(p, a) { var cs = cosA(a), sn = sinA(a); return [p[0] * cs - p[1] * sn, p[0] * sn + p[1] * cs]; }

  // ---------- sizes ----------
  // rings: the square's edge, then each ring road, the last being the edge of the built-up town. block: the side-street spacing in feet.
  // hull: a station's radius; deck: a station's module block [across, deep] in feet.
  var SIZES = {
    village:    { roads: [3, 4], rings: [44, 215], block: 125, lot: [18, 28], depth: [18, 24], density: 820, falloff: 35, margin: 170,
                  stalls: 0, farms: [2, 4], dropout: 0, maxU: 1, maxV: 1, hamlet: true, back: 0, hull: 125, deck: [62, 46] },
    town:       { roads: [3, 4], rings: [62, 220, 400], block: 140, lot: [16, 25], depth: [22, 32], density: 860, falloff: 32, margin: 190,
                  stalls: 6, farms: [1, 3], dropout: 12, back: 250, hull: 190, deck: [66, 48] },
    city:       { roads: [4, 5], rings: [84, 280, 520, 730], block: 165, lot: [16, 26], depth: [24, 36], density: 900, falloff: 30,
                  margin: 200, stalls: 10, farms: [2, 3], dropout: 18, back: 400, hull: 330, deck: [70, 50] },
    metropolis: { roads: [5, 6], rings: [112, 350, 640, 905, 1125], block: 190, lot: [19, 30], depth: [26, 40], density: 945, falloff: 30,
                  margin: 210, stalls: 16, farms: [2, 4], dropout: 20, back: 250, hull: 520, deck: [74, 52] }
  };
  var WIDTH = { main: 22, ring: 17, street: 11 };
  var STATION_WIDTH = { main: 14, ring: 10, street: 8 };
  var WEALTH_RANK = { opulent: 0, prosperous: 1, modest: 2, destitute: 3 };
  var TONES = 8;
  // the land layout families (the seed picks one, or the GM does), and a station's hull shapes
  var LAND = ["radial", "grid", "road", "oldtown", "crossroads", "terraced"];
  var HULLS = ["octagon", "capsule", "cross"];
  var LAYOUTS = LAND.concat(["station"]);
  var LAYOUT_LABEL = { radial: "Ring roads", grid: "Grid", road: "Road town", oldtown: "Old town", crossroads: "Crossroads market",
                       terraced: "Terraces", station: "Station", octagon: "Octagon hull", capsule: "Capsule hull", cross: "Cross hull" };
  var LANDMARK_LABEL = { well: "Well", market: "Market", hall: "Town hall", temple: "Temple", shrine: "Shrine", park: "Park",
                         garrison: "Garrison", dock: "Dock", hydroponics: "Hydroponic gardens", security: "Security" };
  var LANDMARK_MARK = { well: "W", market: "M", hall: "H", temple: "T", shrine: "S", park: "P", garrison: "G", dock: "D", hydroponics: "G",
                        security: "S" };
  var STATION_LABEL = { hall: ["Administration", "A"], temple: ["Chapel", "C"] };

  function sizeOf(size) { return SIZES[size] ? size : "town"; }
  function isStation(biome) { return biome === "station" || biome === "void"; }

  // ---------- the plan ----------
  // Every layout family builds the same pieces: the square, the roads, and blocks with four corners (c0-c1 the side nearest the square
  // or the grid's first side), each side's kind, and where the block sits (ring, edge, onMain, touchesSquare). The rest is shared.
  function plan(seed, size, shops, opts) {
    opts = opts || {};
    size = sizeOf(size);
    var biome = String(opts.biome || "");
    var base = new root.TGRandom(String(seed == null ? "" : seed)).fork("town-map/v" + MAP_VERSION + "/" + size);
    var S = SIZES[size], lf = base.fork("layout");
    // the seed's picks are always drawn, so choosing what the seed would have picked gives the very same map
    var family = LAND[lf.below(LAND.length)];
    var offCenter = lf.below(100) < (size === "village" ? 30 : 40);
    var askL = String(opts.layout || "auto"), askS = String(opts.square || "auto"), hullAsk = null;
    if (isStation(biome)) { family = "station"; if (HULLS.indexOf(askL) >= 0) hullAsk = askL; else askL = "auto"; }
    else if (LAND.indexOf(askL) >= 0) family = askL;
    else askL = "auto";
    if (askS === "center") offCenter = false; else if (askS === "off-center") offCenter = true; else askS = "auto";
    var out = { format: FORMAT, version: VERSION, map_version: MAP_VERSION, seed: String(seed == null ? "" : seed), size: size, biome: biome,
                choices: { layout: askL, square: askS }, layout: family, square_placement: offCenter ? "off-center" : "center", town_center: [0, 0], hull: null, hull_shape: null, units: "ft",
                bounds: null, square: null, roads: [], blocks: [], buildings: [], landmarks: [], shops: [], fields: [], trees: [] };
    var ctx = { S: S, size: size, base: base, out: out, blocks: [], offCenter: offCenter, lf: lf, sqR: S.rings[0], hullAsk: hullAsk, family: family,
                width: family === "station" ? STATION_WIDTH : WIDTH, countryside: null, farms: null };
    if (family === "radial") layoutRadial(ctx); else if (family === "station") layoutStation(ctx); else layoutLand(ctx, family);

    // the map's bounds: the built-up area (or hull) and a margin, made square
    var xs = [], ys = [];
    ctx.blocks.forEach(function (b) { b.c.forEach(function (q) { xs.push(q[0]); ys.push(q[1]); }); });
    (out.hull || out.square.poly).forEach(function (q) { xs.push(q[0]); ys.push(q[1]); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var marg = family === "station" ? 135 + S.hull * 0.1 : S.margin, half = Math.max(x1 - x0, y1 - y0) / 2 + marg;
    var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    out.bounds = [rnd(mx - half), rnd(my - half), rnd(mx + half), rnd(my + half)];
    out.town_center = [rnd(mx), rnd(my)];
    var bc = [[out.bounds[0], out.bounds[1]], [out.bounds[2], out.bounds[1]], [out.bounds[2], out.bounds[3]], [out.bounds[0], out.bounds[3]]];
    ctx.far = Math.max.apply(null, bc.map(function (q) { return dist(q, [0, 0]); })) + 40;
    if (ctx.roadsOut) ctx.roadsOut();

    landmarks(ctx);
    fillBlocks(ctx);
    if (ctx.countryside) ctx.countryside();
    if (ctx.farms) ctx.farms();

    // nothing kept that lies wholly off the map
    var bb = out.bounds, pad = 30;
    function onMap(q) { return q[0] > bb[0] - pad && q[0] < bb[2] + pad && q[1] > bb[1] - pad && q[1] < bb[3] + pad; }
    out.fields = out.fields.filter(function (f) { return f.poly.some(onMap); });
    out.trees = out.trees.filter(function (t) { return onMap(t); });

    out.shops = placeShops(out, shops || [], base.fork("shops"));
    out.buildings.forEach(function (b) { delete b.at; delete b.d; });   // working values, not part of the plan
    return out;
  }

  // ---------- ring and spoke: main roads out from the square, ring roads around it ----------
  function layoutRadial(ctx) {
    var S = ctx.S, base = ctx.base, out = ctx.out, nRings = S.rings.length, last = nRings - 1, i, j, s;
    var rr = base.fork("roads"), n = rr.between(S.roads[0], S.roads[1]);
    var a0 = rr.below(TURN), gap = TURN / n, jit = Math.floor(gap / 7);
    // off-center: the town reaches farther one way than the other (the square stays at 0,0)
    var lean = ctx.offCenter ? ctx.lf.between(60, 80) / 100 : 0, leanA = ctx.lf.below(TURN);
    var A = [], R = [];
    for (i = 0; i < n; i++) {
      var ri = base.fork("road/" + i), ang = a0 + Math.floor(i * gap) + ri.between(-jit, jit), row = [], rad = [];
      for (j = 0; j < nRings; j++) {
        if (j > 0) ang += ri.between(-64, 64);
        row.push(ang);
        var r0 = S.rings[j] * (100 + ri.between(j === 0 ? -10 : -8, j === 0 ? 10 : 8)) / 100;
        if (j > 0 && lean) { var cl = cosA(ang - leanA); r0 = S.rings[0] + (r0 - S.rings[0]) * (1 + lean * (cl > 0 ? cl : cl * 0.55)) / (1 + lean * 0.3); }
        rad.push(r0);
      }
      A.push(row); R.push(rad);
    }
    var rb = base.fork("bulges"), BULGE = [];
    for (i = 0; i < n; i++) {
      var bl = [];
      for (j = 0; j < nRings; j++) bl.push(j === 0 ? rb.between(-6, 6) : rb.between(-13, 13) * S.rings[j] / 100 * (j === last ? 1.3 : 0.8));
      BULGE.push(bl);
    }
    function road(i) { return i < n ? { a: A[i], r: R[i], off: 0 } : { a: A[0], r: R[0], off: TURN }; }
    function wardAR(i, j, u, v) {
      var L = road(i), Rt = road(i + 1);
      var aIn = lerp(L.a[j], Rt.a[j] + Rt.off, u), aOut = lerp(L.a[j + 1], Rt.a[j + 1] + Rt.off, u);
      var hump = sinA(u * TURN / 2), bl = BULGE[i % n];
      var rIn = lerp(L.r[j], Rt.r[j], u) + bl[j] * hump, rOut = lerp(L.r[j + 1], Rt.r[j + 1], u) + bl[j + 1] * hump;
      return [lerp(aIn, aOut, v), lerp(rIn, rOut, v)];
    }
    function wardXY(i, j, u, v) { var ar = wardAR(i, j, u, v); return polar(ar[0], ar[1]); }

    var sq = [];
    for (i = 0; i < n; i++) for (s = 0; s < 6; s++) sq.push(pt(wardXY(i, 0, s / 6, 0)));
    out.square = { poly: sq };

    var mains = [];
    for (i = 0; i < n; i++) {
      var pts = [];
      for (j = 0; j < last; j++) for (var q = 0; q < 4; q++) pts.push(pt(wardXY(i, j, 0, q / 4)));
      pts.push(pt(polar(A[i][last], R[i][last])));
      var road1 = { id: "m" + (i + 1), kind: "main", width: WIDTH.main, closed: false, points: pts };
      mains.push(road1); out.roads.push(road1);
    }
    var ext = [];
    ctx.roadsOut = function () {                     // out past the edge of town, once the map's size is known
      for (var i = 0; i < n; i++) {
        var re = base.fork("road/" + i + "/out"), ea = A[i][last], er = R[i][last], nodes = [[er, ea]];
        while (er < ctx.far) { er += re.between(130, 210); ea += re.between(-60, 60); nodes.push([er, ea]); mains[i].points.push(pt(polar(ea, er))); }
        ext.push(nodes);
      }
    };
    function roadAngleAt(i, r) {
      var nodes = ext[i % n], off = i >= n ? TURN : 0;
      if (r <= nodes[0][0]) return nodes[0][1] + off;
      for (var m = 1; m < nodes.length; m++) {
        if (r <= nodes[m][0]) return lerp(nodes[m - 1][1], nodes[m][1], (r - nodes[m - 1][0]) / (nodes[m][0] - nodes[m - 1][0])) + off;
      }
      return nodes[nodes.length - 1][1] + off;
    }
    for (j = 1; j < last; j++) {
      var ring = [];
      for (i = 0; i < n; i++) for (s = 0; s < 8; s++) ring.push(pt(wardXY(i, j, s / 8, 0)));
      out.roads.push({ id: "r" + j, kind: "ring", width: WIDTH.ring, closed: true, points: ring });
    }

    var blocks = [], streetN = 0, c, d;
    for (i = 0; i < n; i++) {
      for (j = 0; j < last; j++) {
        var wr = base.fork("ward/" + i + "/" + j);
        var mid = wardAR(i, j, 0.5, 0.5), span = (wardAR(i, j, 1, 0.5)[0] - wardAR(i, j, 0, 0.5)[0]) / K * mid[1];
        var depth = wardAR(i, j, 0.5, 1)[1] - wardAR(i, j, 0.5, 0)[1];
        var bs = S.block * (j === 0 ? 0.85 : j === 1 ? 0.9 : 1);
        var nu = Math.min(S.maxU || 99, Math.max(1, rnd(span / bs))), cuts = [0];
        for (c = 1; c < nu; c++) cuts.push(c / nu + wr.between(-18, 18) / (100 * nu));
        cuts.push(1);
        for (c = 1; c < nu; c++) {
          out.roads.push({ id: "s" + (++streetN), kind: "street", width: WIDTH.street, closed: false,
                           points: [pt(wardXY(i, j, cuts[c], 0)), pt(wardXY(i, j, cuts[c], 0.5)), pt(wardXY(i, j, cuts[c], 1))] });
        }
        for (c = 0; c < nu; c++) {
          var nv = Math.min(S.maxV || 99, Math.max(1, rnd(depth / (bs * (wr.between(80, 125) / 100))))), vc = [0];
          for (d = 1; d < nv; d++) vc.push(d / nv + wr.between(-15, 15) / (100 * nv));
          vc.push(1);
          for (d = 1; d < nv; d++) {
            out.roads.push({ id: "s" + (++streetN), kind: "street", width: WIDTH.street, closed: false,
                             points: [pt(wardXY(i, j, cuts[c], vc[d])), pt(wardXY(i, j, (cuts[c] + cuts[c + 1]) / 2, vc[d])),
                                      pt(wardXY(i, j, cuts[c + 1], vc[d]))] });
          }
          for (d = 0; d < nv; d++) blocks.push({ i: i, j: j, u0: cuts[c], u1: cuts[c + 1], v0: vc[d], v1: vc[d + 1] });
        }
      }
    }
    function sideKind(b, which) {
      if (which === "l") return b.u0 === 0 ? "main" : "street";
      if (which === "r") return b.u1 === 1 ? "main" : "street";
      if (which === "in") return b.v0 === 0 ? (b.j === 0 ? "square" : "ring") : "street";
      return b.v1 === 1 ? (b.j + 1 < last ? "ring" : "outer") : "street";
    }
    var INSET = { main: WIDTH.main / 2 + 3, ring: WIDTH.ring / 2 + 3, street: WIDTH.street / 2 + 1, square: 5, outer: 0 }, rMax = 0;
    blocks.forEach(function (b) {
      var iL = INSET[sideKind(b, "l")], iR = INSET[sideKind(b, "r")], iI = INSET[sideKind(b, "in")], iO = INSET[sideKind(b, "out")];
      function corner(u, v, du, dv) { var ar = wardAR(b.i, b.j, u, v), r = ar[1] + dv; rMax = Math.max(rMax, r); return polar(ar[0] + du / r * K, r); }
      b.c = [corner(b.u0, b.v0, iL, iI), corner(b.u1, b.v0, -iR, iI), corner(b.u1, b.v1, -iR, -iO), corner(b.u0, b.v1, iL, -iO)];
      b.sides = { l: sideKind(b, "l"), r: sideKind(b, "r"), "in": sideKind(b, "in"), out: sideKind(b, "out") };
      b.ward = [b.i, b.j]; b.ring = b.j; b.edge = b.j === last - 1 && b.v1 === 1; b.onMain = b.u0 === 0 || b.u1 === 1;
      b.touchesSquare = b.j === 0 && b.v0 === 0;
      b.use = S.hamlet ? "hamlet" : "houses";
      ctx.blocks.push(b);
    });
    ctx.rMax = rMax; ctx.lastRing = last - 1;

    // past the edge of town: fields between the roads, woods, farmsteads along the roads
    ctx.countryside = function () {
      var fr = base.fork("fields"), fieldTo = ctx.far * 0.95, c, t, e;
      for (var i = 0; i < n; i++) {
        var band = 0;                                 // just past this ward's outer edge
        for (var u = 0; u <= 8; u++) band = Math.max(band, wardAR(i, last - 1, u / 8, 1)[1] + 22);
        while (band < fieldTo) {
          var bd = fr.between(140, 230), b0 = band, b1 = Math.min(fieldTo, band + bd);
          var aL0 = roadAngleAt(i, b0) + (WIDTH.main / 2 + 8) / b0 * K, aR0 = roadAngleAt(i + 1, b0) - (WIDTH.main / 2 + 8) / b0 * K;
          var spanFt = (aR0 - aL0) / K * b0, nf = Math.max(1, rnd(spanFt / fr.between(170, 260))), fc = [0];
          for (c = 1; c < nf; c++) fc.push(c / nf + fr.between(-12, 12) / (100 * nf));
          fc.push(1);
          for (c = 0; c < nf; c++) {
            var roll = fr.below(100), crop = fr.below(6), field = [], steps = 4;
            for (e = 0; e <= steps; e++) field.push(fieldPt(i, b0 + 4, fc[c], fc[c + 1], e / steps));
            for (e = steps; e >= 0; e--) field.push(fieldPt(i, b1 - 4, fc[c], fc[c + 1], e / steps));
            if (roll < 14) {
              var wn = Math.min(60, rnd((b1 - b0) * spanFt / nf / 700));
              for (t = 0; t < wn; t++) {
                var fp = fieldPt(i, lerp(b0 + 8, b1 - 8, fr.between(0, 100) / 100), fc[c], fc[c + 1], fr.between(6, 94) / 100);
                out.trees.push([fp[0], fp[1], fr.between(8, 14)]);
              }
            } else if (roll >= 26) out.fields.push({ crop: crop, poly: field, furrow: fr.below(2) });
          }
          band = b1;
        }
      }
      function fieldPt(i, r, c0, c1, s) {
        var aL = roadAngleAt(i, r) + (WIDTH.main / 2 + 8) / r * K, aR = roadAngleAt(i + 1, r) - (WIDTH.main / 2 + 8) / r * K;
        var a = lerp(aL, aR, lerp(c0, c1, s)), g = 4 / r * K;
        a += s <= 0 && c0 > 0 ? g : s >= 1 && c1 < 1 ? -g : 0;
        return pt(polar(a, r));
      }
    };
    ctx.farms = function () {
      var farm = base.fork("farms");
      for (var i = 0; i < n; i++) {
        var count = farm.between(S.farms[0], S.farms[1]);
        for (var t = 0; t < count; t++) {
          var rF = R[i][last] + farm.between(60, rnd(S.margin + 40)), aF = roadAngleAt(i, rF), side = farm.below(2) ? 1 : -1;
          farmstead(ctx, farm, polar(aF, rF), [cosA(aF), sinA(aF)], side);
        }
      }
    };
  }

  // a farmstead beside a road: at point c on a road running along unit vector `along`, on one side
  function farmstead(ctx, farm, c, along, side) {
    var off = WIDTH.main / 2 + farm.between(8, 14), wF = farm.between(22, 30), dF = farm.between(16, 20);
    var across = [-along[1] * side, along[0] * side], p0 = [c[0] + across[0] * off, c[1] + across[1] * off];
    var poly = [[p0[0] - along[0] * wF / 2, p0[1] - along[1] * wF / 2], [p0[0] + along[0] * wF / 2, p0[1] + along[1] * wF / 2],
                [p0[0] + along[0] * wF / 2 + across[0] * dF, p0[1] + along[1] * wF / 2 + across[1] * dF],
                [p0[0] - along[0] * wF / 2 + across[0] * dF, p0[1] - along[1] * wF / 2 + across[1] * dF]].map(pt);
    var cc = centroid(poly);
    ctx.out.fields = ctx.out.fields.filter(function (f) { return !inside(f.poly, cc[0], cc[1]); });
    ctx.out.trees = ctx.out.trees.filter(function (t) { return dist(t, cc) > t[2] + 16; });
    addBuilding(ctx, poly, null, "road", farm.below(TONES));
  }
  function addBuilding(ctx, poly, block, front, tone) {
    var at = centroid(poly);
    ctx.out.buildings.push({ id: ctx.out.buildings.length + 1, block: block, front: front, tone: tone, poly: poly, at: at,
                             d: rnd(Math.sqrt(at[0] * at[0] + at[1] * at[1])) });
  }

  // ---------- a grid of lines, a little turned and uneven, inside an oval town; also a station's decks ----------
  // g: { cell: [across, deep] spacing, jitter, extent [ax, ay], center [ex, ey], square [half w, half h], mains, inside(x, y) }
  function gridTown(ctx, g, rng) {
    var out = ctx.out, rot = g.rot, W = ctx.width, i, k;
    function lines(sq, cell, lo, hi, spread) {       // the lines' positions: the square's two, then outward both ways
      var xs = [-sq, sq], x = sq;
      while (x < hi) { x += cell * rng.between(spread[0], spread[1]) / 100; xs.push(x); }
      x = -sq;
      while (x > lo) { x -= cell * rng.between(spread[0], spread[1]) / 100; xs.unshift(x); }
      return xs;
    }
    var X = lines(g.square[0], g.cell[0], g.center[0] - g.extent[0], g.center[0] + g.extent[0], g.spread);
    var Y = lines(g.square[1], g.cell[1], g.center[1] - g.extent[1], g.center[1] + g.extent[1], g.spread);
    var nx = X.length, ny = Y.length, sx = X.indexOf(-g.square[0]), sy = Y.indexOf(-g.square[1]);
    var J = [];                                      // every crossing, nudged a little
    for (i = 0; i < nx; i++) { J.push([]); for (k = 0; k < ny; k++) J[i].push([X[i] + rng.between(-g.jitter, g.jitter), Y[k] + rng.between(-g.jitter, g.jitter)]); }
    for (i = sx; i <= sx + 1; i++) for (k = sy; k <= sy + 1; k++) J[i][k] = [X[i], Y[k]];
    var warp = g.warp || null, w0 = warp ? warp([0, 0]) : null;
    function world(p) {                              // local feet -> map feet: bent (some families), then turned
      if (warp) { var q = warp(p); p = [q[0] - w0[0], q[1] - w0[1]]; }
      return rotate(p, rot);
    }
    // which cells are built: inside the town's shape (a little ragged); the square's cell is the square
    var on = [];
    for (i = 0; i < nx - 1; i++) {
      on.push([]);
      for (k = 0; k < ny - 1; k++) {
        var cx = (X[i] + X[i + 1]) / 2, cy = (Y[k] + Y[k + 1]) / 2;
        on[i].push(i === sx && k === sy ? "square" : g.inside(cx, cy, rng) ? "block" : "");
      }
    }
    function cell(i, k) { return i < 0 || k < 0 || i >= nx - 1 || k >= ny - 1 ? "" : on[i][k]; }
    var mainX = {}, mainY = {};
    mainX[sx] = 1; mainY[sy] = 1;
    if (g.ringMains) { mainX[sx + 1] = 1; mainY[sy + 1] = 1; }     // roads on all four sides of the square
    (g.mainsX || []).forEach(function (m) { mainX[m] = 1; }); (g.mainsY || []).forEach(function (m) { mainY[m] = 1; });
    if (g.extraMain) {
      var spareX = []; for (i = 1; i < nx - 1; i++) if (Math.abs(i - sx) >= 2) spareX.push(i);
      if (spareX.length) mainX[rng.pick(spareX)] = 1;
    }
    out.square = { poly: [J[sx][sy], J[sx + 1][sy], J[sx + 1][sy + 1], J[sx][sy + 1]].map(world).map(pt) };
    // roads: each line's stretches that have built cells (or the square) beside them; main lines run on out of town
    var roadN = 0, mainRoads = [];
    function addLine(getPt, count, isMain, beside, idp) {
      var run = [];
      function flush() {
        if (run.length >= 2) {
          var r = { id: (isMain ? "m" : "s") + (++roadN), kind: isMain ? "main" : "street", width: isMain ? W.main : W.street, closed: false,
                    points: run.map(world).map(pt) };
          out.roads.push(r);
          if (isMain) mainRoads.push({ road: r, first: run[0], last: run[run.length - 1], dir: idp });
        }
        run = [];
      }
      for (var m = 0; m < count; m++) {
        var used = beside(m) || beside(m - 1);
        if (used) run.push(getPt(m)); else flush();
      }
      flush();
    }
    for (i = 0; i < nx; i++) {
      addLine(function (m) { return J[i][m]; }, ny, !!mainX[i], function (m) { return !!(cell(i - 1, m) || cell(i, m)); }, [0, 1]);
    }
    for (k = 0; k < ny; k++) {
      addLine(function (m) { return J[m][k]; }, nx, !!mainY[k], function (m) { return !!(cell(m, k - 1) || cell(m, k)); }, [1, 0]);
    }
    // blocks
    var INSET = { main: W.main / 2 + 3, street: W.street / 2 + 1, square: W.street / 2 + 2, outer: W.street / 2 + 1 }, rMax = 0;
    function kindOf(isMain, across) { return across === "square" ? "square" : isMain ? "main" : across ? "street" : "outer"; }
    for (i = 0; i < nx - 1; i++) {
      for (k = 0; k < ny - 1; k++) {
        if (on[i][k] !== "block") continue;
        var sides = { "in": kindOf(mainY[k], cell(i, k - 1)), r: kindOf(mainX[i + 1], cell(i + 1, k)), out: kindOf(mainY[k + 1], cell(i, k + 1)),
                      l: kindOf(mainX[i], cell(i - 1, k)) };
        var raw = [J[i][k], J[i + 1][k], J[i + 1][k + 1], J[i][k + 1]];
        var cc = insetQuad(raw, [INSET[sides["in"]], INSET[sides.r], INSET[sides.out], INSET[sides.l]]).map(world);
        var mid = world([(X[i] + X[i + 1]) / 2, (Y[k] + Y[k + 1]) / 2]), dm = dist(mid, [0, 0]);
        cc.forEach(function (q) { rMax = Math.max(rMax, dist(q, [0, 0])); });
        ctx.blocks.push({ c: cc, sides: sides, ward: [i, k], ring: Math.floor(dm / Math.max(g.cell[0], g.cell[1]) / 1.4), dm: dm,
                          edge: !cell(i - 1, k) || !cell(i + 1, k) || !cell(i, k - 1) || !cell(i, k + 1),
                          onMain: !!(mainX[i] || mainX[i + 1] || mainY[k] || mainY[k + 1]),
                          touchesSquare: sides["in"] === "square" || sides.r === "square" || sides.out === "square" || sides.l === "square" });
      }
    }
    var ringMax = 0;
    ctx.blocks.forEach(function (b) { ringMax = Math.max(ringMax, b.ring); });
    ctx.rMax = rMax; ctx.lastRing = ringMax;
    ctx.grid = { rot: rot, mainRoads: mainRoads, world: world, X: X, Y: Y, mainX: mainX, mainY: mainY, J: J, sx: sx, sy: sy };
    var sqW = X[sx + 1] - X[sx], sqH = Y[sy + 1] - Y[sy];
    ctx.sqR = Math.min(sqW, sqH) / 2;
  }

  // ---------- the land families built on a street lattice: grid, road town, old town, crossroads market, terraces ----------
  // Each is the same lattice of crossings, shaped differently: its spacing, how much the crossings wander, the town's outline, which
  // lines are main roads, and a smooth bend of the whole lattice (a curving street, winding lanes, terraces across a slope).
  function layoutLand(ctx, kind) {
    var S = ctx.S, base = ctx.base, out = ctx.out, rng = base.fork(kind), last = S.rings.length - 1, village = !!S.hamlet;
    var Rt = S.rings[last] * (village ? 0.82 : 1), dep = 2 * S.depth[1] + 30;
    var K0 = { grid:       { ex: village ? [1.12, 0.96] : [1.06, 0.86], cell: village ? [80, 72] : [S.block * 0.95, Math.max(S.block * 0.62, dep)], spread: [82, 122], jit: 6, sq: [0.85, 0.7] },
               road:       { ex: village ? [2.0, 0.56] : [1.85, 0.5], cell: village ? [70, 95] : [S.block * 0.7, Math.max(S.block * 0.6, dep)], spread: [80, 125], jit: 5, sq: [0.9, 0.6] },
               oldtown:    { ex: [1.02, 0.92], cell: village ? [95, 90] : [S.block * 0.8, Math.max(S.block * 0.7, dep)], spread: [65, 140], jit: 0, sq: [0.75, 0.65] },
               crossroads: { ex: [0.95, 0.95], cell: village ? [95, 95] : [S.block * 0.85, Math.max(S.block * 0.7, dep)], spread: [85, 118], jit: 5, sq: village ? [1.05, 1.05] : [1.5, 1.5] },
               terraced:   { ex: [1.07, 0.81], cell: village ? [95, 80] : [S.block * 0.95, Math.max(S.block * 0.5, dep)], spread: [85, 120], jit: 3, sq: [0.8, 0.9] } }[kind];
    var ax = Rt * K0.ex[0] * rng.between(96, 104) / 100, ay = Rt * K0.ex[1] * rng.between(96, 104) / 100;
    var lean = ctx.offCenter ? rng.between(30, 45) / 100 : rng.between(0, 6) / 100, la = rng.below(TURN);
    // a road town's square sits somewhere along its street; the others lean any way
    var center = kind === "road" ? [ax * lean * (rng.below(2) ? 1 : -1) * 1.3, 0] : [ax * lean * cosA(la), ay * lean * sinA(la)];
    var sq0 = S.rings[0] * (village ? 1.35 : 1), jit = K0.jit || Math.floor(Math.min(K0.cell[0], K0.cell[1]) * 0.16);
    var warp = null, A, L, L2, ph = rng.below(TURN), ph2 = rng.below(TURN);
    if (kind === "road") { A = rng.between(50, 110) * (village ? 0.6 : 1); L = ax * rng.between(150, 220) / 100;
                           warp = function (p) { return [p[0], p[1] + A * sinA(p[0] * TURN / L + ph)]; }; }
    else if (kind === "terraced") {                  // rows bent evenly, like contour lines around a hill
      A = ax * rng.between(150, 210) / 100 * (rng.below(2) ? 1 : -1);
      warp = function (p) { return [p[0], p[1] + p[0] * p[0] / (2 * A)]; };
    }
    else if (kind === "oldtown") { A = Math.min(K0.cell[0], K0.cell[1]) * 0.42; L = K0.cell[0] * 4.2; L2 = K0.cell[1] * 3.7;
                                   warp = function (p) { return [p[0] + A * sinA(p[1] * TURN / L2 + ph), p[1] + A * sinA(p[0] * TURN / L + ph2)]; }; }
    var rag = kind === "oldtown" ? [-26, 14] : [-12, 10];
    var g = { rot: kind === "road" || kind === "terraced" ? rng.between(-300, 300) : rng.between(-140, 140) + (rng.below(2) ? QUARTER : 0),
              jitter: jit, spread: K0.spread, cell: K0.cell, extent: [ax, ay], center: center, warp: warp, ringMains: kind === "crossroads",
              square: [sq0 * K0.sq[0], sq0 * K0.sq[1]], extraMain: !village && kind === "grid" && rng.below(100) < 60,
              inside: function (x, y, r) {
                var dx = (x - center[0]) / ax, dy = (y - center[1]) / ay;
                return dx * dx + dy * dy < 1 + r.between(rag[0], rag[1]) / 100;
              } };
    gridTown(ctx, g, rng);
    ctx.blocks.forEach(function (b) { b.use = "houses"; });       // a lattice village is small blocks of houses, not a hamlet
    if (kind === "crossroads") ctx.bigMarket = true;
    var G = ctx.grid;
    function toward(p, d) {                          // the map direction of local direction d at local point p
      var a = G.world(p), b = G.world([p[0] + d[0] * 10, p[1] + d[1] * 10]), l = dist(a, b) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    }
    ctx.roadsOut = function () {                     // main lines run on to the edge of the map
      G.mainRoads.forEach(function (m) {
        [["first", -1], ["last", 1]].forEach(function (end) {
          var p = m[end[0]], d = m.dir, steps = Math.ceil(ctx.far * 1.3 / 160), pts = [];
          for (var s = 1; s <= steps; s++) pts.push(pt(G.world([p[0] + d[0] * end[1] * s * 160, p[1] + d[1] * end[1] * s * 160])));
          if (end[1] < 0) m.road.points = pts.reverse().concat(m.road.points); else m.road.points = m.road.points.concat(pts);
        });
      });
    };
    function nearMain(x, y, pad) {                   // local x, y within pad feet of a main line (which run on forever)
      for (var i in G.mainX) if (Math.abs(x - G.X[i]) < pad) return true;
      for (var k in G.mainY) if (Math.abs(y - G.Y[k]) < pad) return true;
      return false;
    }
    ctx.countryside = function () {
      var fr = base.fork("fields"), far = ctx.far * 1.2, y = -far, t;
      while (y < far) {
        var fh = fr.between(110, 200), x = -far;
        while (x < far) {
          var fw = fr.between(160, 260), cx = x + fw / 2, cy = y + fh / 2;
          var dx = (cx - center[0]) / (ax + 70), dy = (cy - center[1]) / (ay + 70), roll = fr.below(100), crop = fr.below(6), furrow = fr.below(2);
          if (dx * dx + dy * dy > 1.05 && !nearMain(cx, cy, Math.max(fw, fh) / 2 + 20)) {
            var poly = [[x + 5, y + 5], [x + fw / 2, y + 5], [x + fw - 5, y + 5], [x + fw - 5, y + fh - 5], [x + fw / 2, y + fh - 5], [x + 5, y + fh - 5]]
              .map(G.world).map(pt);
            if (roll < 14) {
              var wn = Math.min(50, rnd(fw * fh / 800));
              for (t = 0; t < wn; t++) {
                var tp = pt(G.world([x + 10 + (fw - 20) * fr.between(0, 100) / 100, y + 10 + (fh - 20) * fr.between(0, 100) / 100]));
                out.trees.push([tp[0], tp[1], fr.between(8, 14)]);
              }
            } else if (roll >= 26) out.fields.push({ crop: crop, poly: poly, furrow: furrow });
          }
          x += fw;
        }
        y += fh;
      }
    };
    ctx.farms = function () {
      var farm = base.fork("farms");
      G.mainRoads.forEach(function (m) {
        var count = farm.between(S.farms[0], S.farms[1]);
        for (var t = 0; t < count; t++) {
          var end = farm.below(2) ? m.last : m.first, sgn = end === m.last ? 1 : -1, along = farm.between(60, rnd(S.margin + 20));
          var p = [end[0] + m.dir[0] * sgn * along, end[1] + m.dir[1] * sgn * along];
          farmstead(ctx, farm, G.world(p), toward(p, m.dir), farm.below(2) ? 1 : -1);
        }
      });
    };
  }

  // ---------- a station: packed decks of modules inside a hull, docks on the outside ----------
  function layoutStation(ctx) {
    var S = ctx.S, base = ctx.base, out = ctx.out, rng = base.fork("station");
    var shape = rng.pick(HULLS); if (ctx.hullAsk) shape = ctx.hullAsk;
    var Rh = S.hull * { octagon: 1.05, capsule: 0.93, cross: 1.1 }[shape], long = shape === "capsule" ? rng.between(135, 165) / 100 : 1;
    var hx = Rh * long, hy = shape === "capsule" ? Rh * 0.72 : Rh;
    var lean = ctx.offCenter ? rng.between(25, 40) / 100 : 0, la = rng.below(TURN);
    var center = [hx * lean * cosA(la), hy * lean * sinA(la)];
    function inShape(x, y, grow) {                   // the hull's outline, grown by `grow` feet
      var dx = Math.abs(x - center[0]), dy = Math.abs(y - center[1]), a = hx + grow, b = hy + grow;
      if (shape === "octagon") return dx <= a && dy <= b && dx + dy <= (a + b) * 0.72;
      if (shape === "capsule") { var core = a - b; if (dx <= core) return dy <= b; var ex = dx - core; return ex * ex + dy * dy <= b * b; }
      var arm = Math.max(a, b) * 0.46 + grow * 0.5;  // cross: a hub and four arms
      return (dx <= a && dy <= arm) || (dy <= b && dx <= arm) || (dx * dx + dy * dy <= (arm * 1.55) * (arm * 1.55));
    }
    var g = { rot: rng.below(3) === 0 ? QUARTER / 2 : 0, jitter: 0, spread: [92, 110], cell: S.deck, extent: [hx, hy],
              center: center, square: [S.deck[0] * 0.75, S.deck[1] * 0.85], extraMain: S.hull > 150,
              inside: function (x, y) { return inShape(x, y, -S.deck[1] * 0.35); } };
    gridTown(ctx, g, rng);
    ctx.blocks.forEach(function (b) { b.use = "modules"; });
    // the hull: the outline traced around the modules, a little outside them
    var G = ctx.grid, hull = [], N = 48, m;
    for (m = 0; m < N; m++) {
      var a = m * TURN / N, lo = 0, hi = Math.max(hx, hy) * 2.2;
      for (var it = 0; it < 24; it++) { var md = (lo + hi) / 2, q = polar(a, md); if (inShape(center[0] + q[0], center[1] + q[1], 18)) lo = md; else hi = md; }
      var pl = polar(a, lo);
      hull.push(pt(G.world([center[0] + pl[0], center[1] + pl[1]])));
    }
    out.hull = hull; out.hull_shape = shape;
    // main corridors run out through the hull to docks
    ctx.roadsOut = function () {
      var dr = base.fork("docks"), pods = [];
      G.mainRoads.forEach(function (mr) {
        [["first", -1], ["last", 1]].forEach(function (end) {
          var p = mr[end[0]], d = mr.dir, s = 0, pts = [];
          while (s < 400 && inShape(p[0] + d[0] * end[1] * s, p[1] + d[1] * end[1] * s, 30)) s += 10;
          if (s >= 400) return;
          var reach = s + dr.between(30, 55);
          pts.push(pt(G.world([p[0] + d[0] * end[1] * reach, p[1] + d[1] * end[1] * reach])));
          if (end[1] < 0) mr.road.points = pts.concat(mr.road.points); else mr.road.points = mr.road.points.concat(pts);
          var c = [p[0] + d[0] * end[1] * (reach + 16), p[1] + d[1] * end[1] * (reach + 16)], w = d[0] ? 16 : 24, h = d[0] ? 24 : 16;
          pods.push([[c[0] - w, c[1] - h], [c[0] + w, c[1] - h], [c[0] + w, c[1] + h], [c[0] - w, c[1] + h]].map(G.world).map(pt));
        });
      });
      pods.forEach(function (pod, i) {
        out.landmarks.push({ kind: "dock", label: LANDMARK_LABEL.dock, mark: LANDMARK_MARK.dock, block: null, polys: [pod], circle: null, at: centroid(pod) });
      });
    };
  }

  // ---------- landmarks: whole blocks, the well and the market ----------
  function landmarks(ctx) {
    var S = ctx.S, out = ctx.out, blocks = ctx.blocks, lr = ctx.base.fork("landmarks"), taken = {}, station = out.layout === "station";
    var last = ctx.lastRing;
    blocks.forEach(function (b, idx) {
      b.id = "b" + (idx + 1);
      b.W = (dist(b.c[0], b.c[1]) + dist(b.c[3], b.c[2])) / 2;
      b.H = (dist(b.c[0], b.c[3]) + dist(b.c[1], b.c[2])) / 2;
    });
    function claim(filter, use) {
      var pool = blocks.filter(function (b) { return !taken[b.id] && b.W > (station ? 34 : 50) && b.H > (station ? 30 : 50) && filter(b); });
      if (!pool.length) return null;
      var b = lr.pick(pool);
      taken[b.id] = use;
      if (b.use !== "hamlet") b.use = use === "park" ? "park" : "landmark";   // a hamlet keeps its houses around it
      return b;
    }
    var want = station ? { village: ["hall"], town: ["hall", "temple", "hydroponics"], city: ["hall", "temple", "hydroponics", "security"],
                           metropolis: ["hall", "temple", "hydroponics", "security", "hydroponics"] }[ctx.size]
                       : { village: ["shrine"], town: ["hall", "temple"], city: ["hall", "temple", "park", "shrine"],
                           metropolis: ["hall", "temple", "park", "shrine", "garrison", "park"] }[ctx.size];
    var usedWard = {};
    want.forEach(function (kind) {
      var b;
      if (kind === "hall") b = claim(function (x) { return x.touchesSquare; }, kind) || claim(function (x) { return x.ring <= 1; }, kind);
      else if (kind === "temple") b = claim(function (x) { return x.ring <= 1 && !usedWard[x.ward.join("/")]; }, kind) ||
                                      claim(function (x) { return x.ring <= 2; }, kind);
      else if (kind === "shrine") b = claim(function (x) { return x.ring >= Math.min(1, last) && x.ring >= last - 1; }, kind) || claim(function () { return true; }, kind);
      else if (kind === "park" || kind === "hydroponics") b = claim(function (x) { return x.ring >= 1 && !x.edge; }, kind) || claim(function () { return true; }, kind);
      else if (kind === "garrison" || kind === "security") b = claim(function (x) { return x.edge && x.onMain; }, kind) || claim(function (x) { return x.edge; }, kind);
      if (!b) return;
      usedWard[b.ward.join("/")] = 1;
      var polys, F = frame(b);
      if (kind === "hall") {
        var hw = Math.min(b.W * 0.4, 42), hd = Math.min(b.H * (station ? 0.4 : 0.32), 26), m0 = F.inner;
        polys = [[F.at(-hw, 3, m0), F.at(hw, 3, m0), F.at(hw, 3 + 2 * hd, m0), F.at(-hw, 3 + 2 * hd, m0)]];
      } else if ((kind === "temple" || kind === "shrine") && !station) {
        var sc = kind === "shrine" ? 0.6 : 1, L = Math.max(44, Math.min(b.H * 0.8, 96) * sc), nw = Math.max(12, L * 0.3) / 2;
        var tl = Math.min(b.W * 0.78, L * 0.8) / 2, ty0 = L * 0.12, ty1 = ty0 + 2 * nw, l2 = L / 2;
        polys = [[[-nw, -l2], [nw, -l2], [nw, ty0], [tl, ty0], [tl, ty1], [nw, ty1], [nw, l2], [-nw, l2], [-nw, ty1], [-tl, ty1],
                  [-tl, ty0], [-nw, ty0]].map(function (q) { return F.at(q[0], -q[1]); })];
      } else if (kind === "temple") {              // a station chapel: an octagon
        var rc = Math.min(b.W, b.H) * 0.4, oc = [];
        for (var o = 0; o < 8; o++) { var pc = polar(o * TURN / 8 + TURN / 16, rc); oc.push(F.at(pc[0], pc[1])); }
        polys = [oc];
      } else if (kind === "garrison" || kind === "security") {
        var g = Math.min(b.W, b.H) * 0.4, th = station ? 9 : 12;
        polys = [[[-g, -g], [g, -g], [g, -g + th], [-g, -g + th]], [[-g, g - th], [g, g - th], [g, g], [-g, g]],
                 [[-g, -g + th], [-g + th, -g + th], [-g + th, g - th], [-g, g - th]], [[g - th, -g + th], [g, -g + th], [g, g - th], [g - th, g - th]]]
          .map(function (poly) { return poly.map(function (q) { return F.at(q[0], q[1]); }); });
      } else if (kind === "hydroponics") {
        polys = [];
        for (var st = 0; st < 4; st++) polys.push(quad(b.c, 0.08, 0.92, 0.08 + st * 0.225, 0.08 + st * 0.225 + 0.16));
      } else polys = [];
      b.pre = polys;
      var label = station && STATION_LABEL[kind] ? STATION_LABEL[kind] : [LANDMARK_LABEL[kind], LANDMARK_MARK[kind]];
      var lm = { kind: kind, label: label[0], mark: label[1], block: b.id, polys: polys, circle: null, at: centroid(b.c.map(pt)) };
      if (kind === "hall") lm.at = centroid(polys[0]);
      out.landmarks.push(lm);
      if (kind === "park") {
        var tr = ctx.base.fork("park/" + b.id), count = Math.min(40, Math.max(6, rnd(b.W * b.H / 900)));
        for (var t = 0; t < count; t++) {
          var p = bilinear(b.c, tr.between(8, 92) / 100, tr.between(8, 92) / 100);
          out.trees.push([rnd(p[0]), rnd(p[1]), tr.between(7, 12)]);
        }
        lm.polys = [b.c.map(pt)];
      }
    });
    // the well (not on a station), and market stalls, in the square
    var wa = lr.below(TURN), wellAt = pt(polar(wa, ctx.sqR * 0.3));
    if (!station) out.landmarks.push({ kind: "well", label: LANDMARK_LABEL.well, mark: LANDMARK_MARK.well, block: null, polys: [],
                                       circle: [wellAt[0], wellAt[1], 6], at: wellAt });
    var big = !!ctx.bigMarket, nStalls = station ? Math.max(6, S.stalls + 4) : big ? Math.max(8, S.stalls * 2) : S.stalls;
    if (nStalls) {
      var stalls = [], sa = wa + TURN / 2, sr = ctx.sqR * (station ? 0.6 : big ? 0.58 : 0.5);
      for (var s2 = 0; s2 < nStalls; s2++) {
        var ang2 = sa + (s2 - nStalls / 2) * (TURN / (nStalls * (station ? 1.15 : big ? 1.2 : 2.6))), cx = polar(ang2, sr), tx = cosA(ang2 + QUARTER), ty = sinA(ang2 + QUARTER);
        var nx = cosA(ang2), ny = sinA(ang2), hw2 = station ? 4 : 5, hd2 = station ? 3.5 : 4;
        stalls.push([[cx[0] - tx * hw2 - nx * hd2, cx[1] - ty * hw2 - ny * hd2], [cx[0] + tx * hw2 - nx * hd2, cx[1] + ty * hw2 - ny * hd2],
                     [cx[0] + tx * hw2 + nx * hd2, cx[1] + ty * hw2 + ny * hd2], [cx[0] - tx * hw2 + nx * hd2, cx[1] - ty * hw2 + ny * hd2]].map(pt));
      }
      out.landmarks.push({ kind: "market", label: LANDMARK_LABEL.market, mark: LANDMARK_MARK.market, block: null, polys: stalls, circle: null,
                           at: pt(polar(sa, sr)) });
    }
  }

  // ---------- houses (or a station's modules) in every block ----------
  function fillBlocks(ctx) {
    var S = ctx.S, out = ctx.out, rMax = ctx.rMax || 1;
    ctx.blocks.forEach(function (b) {
      var br = ctx.base.fork("block/" + b.id);
      if (b.use === "houses" && b.edge && br.below(100) < S.dropout) b.use = "open";
      out.blocks.push({ id: b.id, ward: b.ward, ring: b.ring, use: b.use, poly: b.c.map(pt), sides: b.sides });
      if (b.use === "modules") { modules(ctx, b, br); return; }
      if (b.use !== "houses" && b.use !== "hamlet") return;
      var dd = br.between(S.depth[0], S.depth[1]), frac = Math.min(1, dist(centroid(b.c), [0, 0]) / rMax);
      var chance = S.density * (100 - S.falloff * (out.layout === "radial" ? frac : frac * frac)) / 100;
      var W = b.W, H = b.H;
      if (W < 24 || H < 24) return;
      var rowsIO = H >= 2 * dd + 10, rowsLR = W >= 2 * dd + 30 && rowsIO;
      var dIn = rowsIO ? dd : Math.min(H - 4, dd + 8), dOut = rowsIO ? dd : 0;
      if (rowsIO && H < 2 * dd + 24) { dIn = (H - 4) / 2; dOut = dIn; }
      var mine = (b.pre || []).slice(), mid = [(b.c[0][0] + b.c[1][0] + b.c[2][0] + b.c[3][0]) / 4, (b.c[0][1] + b.c[1][1] + b.c[2][1] + b.c[3][1]) / 4];
      function fits(poly) {
        for (var k = 0; k < 4; k++) if (!inside(b.c, poly[k][0], poly[k][1])) return false;
        for (k = 0; k < mine.length; k++) if (overlap(poly, mine[k])) return false;
        return true;
      }
      function rect(e0, e1, along0, along1, set, dep) {
        var len = dist(e0, e1) || 1, tx = (e1[0] - e0[0]) / len, ty = (e1[1] - e0[1]) / len, nx = -ty, ny = tx;
        if ((mid[0] - e0[0]) * nx + (mid[1] - e0[1]) * ny < 0) { nx = -nx; ny = -ny; }
        set += 1.5;
        var f0 = [e0[0] + tx * along0 + nx * set, e0[1] + ty * along0 + ny * set], f1 = [e0[0] + tx * along1 + nx * set, e0[1] + ty * along1 + ny * set];
        return [f0, f1, [f1[0] + nx * dep, f1[1] + ny * dep], [f0[0] + nx * dep, f0[1] + ny * dep]].map(pt);
      }
      function row(e0, e1, side, lo, hi, depth) {
        var len = dist(e0, e1), pos = lo, end = len - hi, built = br.below(1000) < chance;
        while (end - pos >= S.lot[0] * 0.7) {
          var w = br.between(S.lot[0], S.lot[1]);
          if (end - pos - w < S.lot[0] * 0.7) w = end - pos;
          var gapFt = br.between(0, 10) < 3 ? br.between(2, 5) : 0, back = br.between(-3, 3);
          var set = br.between(0, 2) + (frac > 0.6 || b.use === "hamlet" ? br.between(0, 4) : 0);
          var here = br.below(1000) < (built ? 1000 - (1000 - chance) * 0.45 : chance * 0.7), tone = br.below(TONES);
          built = here;
          if (here) {
            var poly = rect(e0, e1, pos, pos + w - gapFt, set, Math.max(10, depth + back));
            if (fits(poly)) { mine.push(poly); addBuilding(ctx, poly, b.id, b.sides[side], tone); }
          }
          pos += w;
        }
      }
      row(b.c[0], b.c[1], "in", 0, 0, dIn);
      if (dOut > 0 && !(b.use === "hamlet" && b.sides.out === "outer")) row(b.c[3], b.c[2], "out", 0, 0, dOut);
      if (rowsLR || b.use === "hamlet") {
        row(b.c[0], b.c[3], "l", dIn + 2, dOut + 2, dd);
        row(b.c[1], b.c[2], "r", dIn + 2, dOut + 2, dd);
      } else if (rowsIO && H > 2 * dd + 40 && W >= 30) {   // a long, narrow block (a wedge by the square): shallower lots down its long sides
        var dn = Math.max(10, Math.min(dd, (W - 6) / 2));
        row(b.c[0], b.c[3], "l", dIn + 2, dOut + 2, dn);
        row(b.c[1], b.c[2], "r", dIn + 2, dOut + 2, dn);
      }
      if (rowsLR && S.back && W > 2 * dd + 48 && H > 2 * dd + 48) {
        for (var cell = 0; cell < 4; cell++) {
          if (br.below(1000) >= S.back) continue;
          var c0 = bilinear(b.c, br.between(30, 70) / 100, br.between(30, 70) / 100), bw = br.between(14, 24), bh = br.between(12, 18);
          var e0 = [c0[0] - (b.c[1][0] - b.c[0][0]) / b.W * bw / 2, c0[1] - (b.c[1][1] - b.c[0][1]) / b.W * bw / 2];
          var e1 = [e0[0] + (b.c[1][0] - b.c[0][0]) / b.W * bw, e0[1] + (b.c[1][1] - b.c[0][1]) / b.W * bw];
          var poly2 = rect(e0, e1, 0, dist(e0, e1), -bh / 2, bh);
          if (fits(poly2)) { mine.push(poly2); addBuilding(ctx, poly2, b.id, "yard", br.below(TONES)); }
        }
      }
      if (rowsLR && W > 2 * dd + 50 && H > 2 * dd + 50) {
        var yt = br.between(0, 3);
        for (var y = 0; y < yt; y++) {
          var p = bilinear(b.c, br.between(35, 65) / 100, br.between(35, 65) / 100), rT = br.between(6, 10), clear = true;
          for (var m = 0; m < mine.length; m++) if (dist(centroid(mine[m]), p) < rT + 12) clear = false;
          if (clear) out.trees.push([rnd(p[0]), rnd(p[1]), rT]);
        }
      }
    });
  }
  // a station block: packed with modules, two back-to-back rows, no yard
  function modules(ctx, b, br) {
    var rows = b.H >= 30 ? 2 : 1, pre = b.pre || [];
    for (var r = 0; r < rows; r++) {
      var t0 = r / rows, t1 = (r + 1) / rows, side = r === 0 ? "in" : "out", pos = 0;
      while (pos < 0.999) {
        var w = br.between(12, 20) / b.W, z = Math.min(1, pos + w);
        if (1 - z < 10 / b.W) z = 1;
        var poly = quad(b.c, pos + 0.6 / b.W, z - 0.6 / b.W, t0 + (r ? 0.6 : 0) / b.H, t1 - (r ? 0 : 0.6) / b.H), clear = true;
        for (var k = 0; k < pre.length; k++) if (overlap(poly, pre[k])) clear = false;
        if (clear && br.below(100) < 96) addBuilding(ctx, poly, b.id, b.sides[side], br.below(TONES));
        pos = z;
      }
    }
  }

  // ---------- which building each shop is in ----------
  function placeShops(p, shops, sr) {
    var town = p.buildings.filter(function (b) { return b.block; });
    if (!town.length) town = p.buildings.slice();
    var byDist = town.slice().sort(function (a, b) { return a.d - b.d || a.id - b.id; });
    var used = {}, shopBlock = {}, placed = [];
    function free(list) { return list.filter(function (b) { return !used[b.id]; }); }
    function band(list, lo, hi) {                      // the lo..hi share (0..100) of a list sorted by distance
      var a = Math.floor(list.length * lo / 100), z = Math.max(a + 1, Math.ceil(list.length * hi / 100));
      return list.slice(a, z);
    }
    function shopFront(list) { var f = list.filter(function (b) { return b.front !== "street" && b.front !== "outer"; }); return f.length ? f : list; }
    // the order shops are placed in: the square first (general store, inn), then the stable, then by wealth; the number stays the shop's
    var order = shops.map(function (s, i) { return i; });
    function prio(i) {
      var s = shops[i] || {};
      if (s.kind === "general" && isFirst(i, "general")) return 0;
      if (s.kind === "services" && s.subkind === "lodging") return 1;
      if (s.kind === "services" && s.subkind === "transport") return 2;
      return 3 + (WEALTH_RANK[s.wealth] == null ? 2 : WEALTH_RANK[s.wealth]);
    }
    function isFirst(i, kind) { for (var k = 0; k < i; k++) if ((shops[k] || {}).kind === kind) return false; return true; }
    order.sort(function (a, b) { return prio(a) - prio(b) || a - b; });
    order.forEach(function (i) {
      var s = shops[i] || {}, r = sr.fork("shop/" + i), pool = free(byDist), pr = prio(i), pick;
      if (!pool.length) return;
      if (p.layout === "station") {                    // a station spreads its shops: one to a module block while blocks last
        var fresh = pool.filter(function (b) { return !shopBlock[b.block]; });
        if (fresh.length) pool = fresh;
      }
      if (pr <= 1) {
        var onSquare = pool.filter(function (b) { return b.front === "square"; });
        pick = r.pick(onSquare.length ? band(onSquare, 0, 60) : band(pool, 0, 8));
      } else if (pr === 2) {
        var mains = pool.filter(function (b) { return b.front === "main" || b.front === "road"; });
        pick = r.pick(band(mains.length ? mains : pool, 65, 100));
      } else if (p.layout === "station") {             // a station's stalls: along the main corridors, spread out from the concourse
        var deck = pool.filter(function (b) { return b.front === "main" || b.front === "square"; });
        if (!deck.length) deck = pool;
        var w1 = s.kind === "services" ? 2 : WEALTH_RANK[s.wealth] == null ? 2 : WEALTH_RANK[s.wealth];
        pick = r.pick(band(deck, [0, 6, 14, 30][w1], [12, 28, 45, 70][w1]));
      } else if (s.kind === "services") {
        pick = r.pick(shopFront(band(pool, 35, 75)));
      } else {
        var w = WEALTH_RANK[s.wealth] == null ? 2 : WEALTH_RANK[s.wealth];
        var lo = [0, 8, 20, 50][w], hi = [14, 35, 60, 100][w];
        pick = r.pick(shopFront(band(pool, lo, hi)));
      }
      used[pick.id] = 1; shopBlock[pick.block] = 1;
      placed.push({ n: i + 1, shop: i, kind: s.kind || "", subkind: s.subkind || "", wealth: s.wealth || "", building: pick.id, at: pick.at });
    });
    return placed.sort(function (a, b) { return a.n - b.n; });
  }

  // ---------- themes ----------
  // Every color, width and font of the drawing. Widths ending in Px are screen pixels; the rest are feet (they scale with the map).
  var THEMES = {
    colorful: {
      key: "colorful", label: "Colorful",
      ground: "#a8c97c", grounds: { desert: "#e6cf95", arctic: "#e9eff1", swamp: "#93ab74", volcanic: "#9b8f82", mountain: "#aebb93",
                                    subterranean: "#a39a8b", plains: "#c2cf86", coastal: "#b6cf88" },
      fields: ["#d9c46a", "#c8b458", "#9fbf5f", "#b8cf72", "#e0b765", "#8fb35a"], furrow: "rgba(90,80,30,.22)", fieldEdge: "#7f9f52",
      fieldEdgePx: 0, tree: "#4f8b3b", treeDark: "#386b2b", treeLight: "#6aa34c",
      road: { main: ["#efdcab", "#b2935c"], ring: ["#efdcab", "#b2935c"], street: ["#e8d4a1", "#c8ad77"] }, roadEdge: 2.5, streetEdge: 1.5,
      square: "#eddcac", squareEdge: "#c9ad73", block: "#c2d999", park: "#8cc46a", blockEdge: null,
      roofs: ["#c9553d", "#d8784a", "#b35f3d", "#8f4b3a", "#557a9c", "#6d94ad", "#c46a47", "#d39a55"],
      roofEdge: "#5b3426", roofEdgePx: 0.7, ridge: "rgba(50,25,15,.38)", ridgePx: 0.8,
      shadow: [2.2, 2.2, "rgba(45,60,30,.28)"],
      landmark: { hall: "#e2b64f", temple: "#f1ede2", shrine: "#f1ede2", garrison: "#9a8f83", market: ["#d0453a", "#f4eee0", "#3a7fc4", "#e6b93a"] },
      landmarkEdge: "#5b3426", well: ["#6fa7d8", "#4f5a63"],
      shop: { general: "#2f7d32", weaponsmith: "#b3322b", armorer: "#5b6874", alchemist: "#7a3cc4", jeweller: "#c48a12", magic: "#2f5fc4",
              services: "#a2542c", other: "#444" },
      badgeText: "#ffffff", badgeRing: "#ffffff", badgePx: 10, badgeFont: "700 11px 'Atkinson Hyperlegible', 'Segoe UI', sans-serif",
      markFill: "#fff8e6", markText: "#5b3426", markRing: "#5b3426", markFont: "700 10px 'Atkinson Hyperlegible', 'Segoe UI', sans-serif",
      highlight: "#ffd23f", highlightEdge: "#1a1f19",
      ink: "#2f3a24", paper: "rgba(255,250,235,.88)", uiFont: "600 11px 'Atkinson Hyperlegible', 'Segoe UI', sans-serif",
      titleFont: "800 34px 'Bricolage Grotesque', 'Segoe UI', sans-serif", legendFont: "16px 'Atkinson Hyperlegible', 'Segoe UI', sans-serif",
      legendBold: "700 16px 'Atkinson Hyperlegible', 'Segoe UI', sans-serif", legendBg: "#fffaf0", legendInk: "#1a1f19",
      // a station (or a town in the void): steel and gunmetal, bright stalls for the shops; these keys replace the ones above
      station: {
        ground: "#10151f", grounds: {}, stars: ["rgba(220,232,255,.75)", "rgba(160,190,255,.45)"], hull: "#5d6671", hullEdge: "#b9c3cd",
        hullEdgePx: 2.5, hullRib: "rgba(20,26,34,.35)",
        road: { main: ["#c9d1d9", "#7c8793"], ring: ["#c9d1d9", "#7c8793"], street: ["#a9b3bd", "#6c7783"] }, roadEdge: 1.5, streetEdge: 1,
        square: "#d7dde3", squareEdge: "#8b96a1", block: "#3d444d", park: "#3d444d", blockEdge: "#2a3038",
        roofs: ["#8d96a0", "#7b848f", "#9aa4ae", "#6f7883", "#a3acb5", "#848d98", "#76808b", "#959fa9"],
        roofEdge: "#262c33", roofEdgePx: 0.7, ridge: "rgba(235,242,250,.35)", ridgePx: 0.8, shadow: [1.4, 1.4, "rgba(0,0,0,.45)"],
        landmark: { hall: "#5b8fd6", temple: "#e4e8ee", hydroponics: "#59c46d", security: "#a3525a", dock: "#c0c8d0",
                    market: ["#ff5a5f", "#ffd23f", "#33d1c6", "#b36bff", "#ff9f1c", "#5cf06b"] },
        landmarkEdge: "#1c2127",
        shop: { general: "#2fe07a", weaponsmith: "#ff4d4d", armorer: "#ffb020", alchemist: "#c46bff", jeweller: "#ffe14d", magic: "#3fb6ff",
                services: "#ff7ac8", other: "#e0e0e0" },
        ink: "#e6ebf1", paper: "rgba(22,28,38,.85)", markFill: "#eef2f6", markText: "#1c2127", markRing: "#1c2127",
        badgeText: "#10151f", badgeRing: "#ffffff"
      }
    },
    parchment: {
      key: "parchment", label: "Parchment",
      ground: "#efe3c4", grounds: {},
      fields: ["#e7d8b3", "#e3d3aa", "#eadcb9", "#e0cfa4", "#e9d9b2", "#e4d5ae"], furrow: "rgba(90,70,40,.18)", fieldEdge: "#a88f62",
      fieldEdgePx: 0.6, tree: "#d8c79e", treeDark: "#6a5437", treeLight: "#e3d4ad",
      road: { main: ["#f8f0dc", "#5a4630"], ring: ["#f8f0dc", "#5a4630"], street: ["#f6eed8", "#8a7352"] }, roadEdge: 1.6, streetEdge: 1,
      square: "#f8f0dc", squareEdge: "#5a4630", block: "#eadcbb", park: "#e2d4ac", blockEdge: "#a88f62",
      roofs: ["#cdb68a", "#c6ae80", "#d2bc92", "#c2a97b", "#cbb387", "#c8b084", "#d0b98e", "#c4ab7e"],
      roofEdge: "#4a3823", roofEdgePx: 0.9, ridge: "rgba(74,56,35,.45)", ridgePx: 0.7,
      shadow: null,
      landmark: { hall: "#b89c68", temple: "#b89c68", shrine: "#b89c68", garrison: "#a58c60", market: ["#c9b185", "#f4ead2", "#c9b185", "#f4ead2"] },
      landmarkEdge: "#3a2a18", well: ["#f8f0dc", "#3a2a18"],
      shop: { general: "#3a2a18", weaponsmith: "#3a2a18", armorer: "#3a2a18", alchemist: "#3a2a18", jeweller: "#3a2a18", magic: "#3a2a18",
              services: "#3a2a18", other: "#3a2a18" },
      badgeText: "#fbf4e2", badgeRing: "#fbf4e2", badgePx: 10, badgeFont: "700 11px Georgia, 'Times New Roman', serif",
      markFill: "#fbf4e2", markText: "#3a2a18", markRing: "#3a2a18", markFont: "700 10px Georgia, 'Times New Roman', serif",
      highlight: "#b3322b", highlightEdge: "#fbf4e2",
      ink: "#3a2a18", paper: "rgba(251,244,226,.9)", uiFont: "italic 11px Georgia, 'Times New Roman', serif",
      titleFont: "700 34px Georgia, 'Times New Roman', serif", legendFont: "16px Georgia, 'Times New Roman', serif",
      legendBold: "700 16px Georgia, 'Times New Roman', serif", legendBg: "#f6ecd2", legendInk: "#3a2a18",
      station: {
        ground: "#efe3c4", grounds: {}, stars: null, hull: "#e2d3ae", hullEdge: "#3a2a18", hullEdgePx: 2.2, hullRib: "rgba(74,56,35,.25)",
        road: { main: ["#f8f0dc", "#5a4630"], ring: ["#f8f0dc", "#5a4630"], street: ["#f6eed8", "#8a7352"] }, roadEdge: 1.3, streetEdge: 0.9,
        square: "#f8f0dc", squareEdge: "#5a4630", block: "#d8c8a0", park: "#d8c8a0", blockEdge: "#8a7352",
        roofs: ["#c9b58c", "#c2ad82", "#cdb993", "#bfa97d", "#c7b288", "#c4af85", "#cbb78f", "#c0aa7f"],
        roofEdge: "#4a3823", roofEdgePx: 0.8, ridge: "rgba(74,56,35,.4)", ridgePx: 0.6, shadow: null,
        landmark: { hall: "#b89c68", temple: "#b89c68", hydroponics: "#a9a070", security: "#a58c60", dock: "#d6c6a0",
                    market: ["#c9b185", "#f4ead2", "#c9b185", "#f4ead2"] },
        landmarkEdge: "#3a2a18",
        shop: { general: "#3a2a18", weaponsmith: "#3a2a18", armorer: "#3a2a18", alchemist: "#3a2a18", jeweller: "#3a2a18", magic: "#3a2a18",
                services: "#3a2a18", other: "#3a2a18" },
        ink: "#3a2a18", paper: "rgba(251,244,226,.9)", markFill: "#fbf4e2", markText: "#3a2a18", markRing: "#3a2a18",
        badgeText: "#fbf4e2", badgeRing: "#fbf4e2"
      }
    }
  };

  // ---------- drawing ----------
  // view: { scale: px per foot, x: the foot at the canvas's left edge, y: the foot at its top edge, dpr }; opts: { selected: shop n }
  function polyPath(path, poly) {
    path.moveTo(poly[0][0], poly[0][1]);
    for (var i = 1; i < poly.length; i++) path.lineTo(poly[i][0], poly[i][1]);
    path.closePath();
  }
  function linePath(path, pts, closed) {
    path.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
    if (closed) path.closePath();
  }
  // Path2D objects built once per plan (world feet), reused on every redraw
  function paths(plan) {
    if (plan._paths) return plan._paths;
    var P = { fields: [], furrows: new Path2D(), roads: { main: new Path2D(), ring: new Path2D(), street: new Path2D() }, square: new Path2D(),
              blocks: new Path2D(), parks: new Path2D(), tones: [], all: new Path2D(), ridges: new Path2D(), trees: [] };
    var i;
    for (i = 0; i < 6; i++) P.fields.push(new Path2D());
    for (i = 0; i < TONES; i++) P.tones.push(new Path2D());
    plan.fields.forEach(function (f) {
      polyPath(P.fields[f.crop % 6], f.poly);
      var q = f.poly, a = q[0], b = q[q.length - 1], c = q[Math.floor(q.length / 2) - 1], d = q[Math.floor(q.length / 2)];
      for (var k = 1; k < 6; k++) {
        var t = k / 6;
        if (f.furrow) { P.furrows.moveTo(lerp(a[0], b[0], t), lerp(a[1], b[1], t)); P.furrows.lineTo(lerp(c[0], d[0], t), lerp(c[1], d[1], t)); }
        else { P.furrows.moveTo(lerp(a[0], c[0], t), lerp(a[1], c[1], t)); P.furrows.lineTo(lerp(b[0], d[0], t), lerp(b[1], d[1], t)); }
      }
    });
    plan.roads.forEach(function (r) { linePath(P.roads[r.kind] || P.roads.street, r.points, r.closed); });
    polyPath(P.square, plan.square.poly);
    plan.blocks.forEach(function (b) { if (b.use !== "open" && b.use !== "hamlet") polyPath(b.use === "park" ? P.parks : P.blocks, b.poly); });
    plan.buildings.forEach(function (b) {
      polyPath(P.tones[b.tone % TONES], b.poly); polyPath(P.all, b.poly);
      var p = b.poly, e1 = dist(p[0], p[1]), e2 = dist(p[1], p[2]);
      if (e1 >= e2) { P.ridges.moveTo((p[0][0] + p[3][0]) / 2, (p[0][1] + p[3][1]) / 2); P.ridges.lineTo((p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2); }
      else { P.ridges.moveTo((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2); P.ridges.lineTo((p[3][0] + p[2][0]) / 2, (p[3][1] + p[2][1]) / 2); }
    });
    if (plan.hull) {
      P.hull = new Path2D(); polyPath(P.hull, plan.hull);
      P.ribs = new Path2D();                          // plating seams: from the hull's middle out to every fourth point, a short way
      var hc = centroid(plan.hull);
      plan.hull.forEach(function (q, k) {
        if (k % 3) return;
        P.ribs.moveTo(lerp(hc[0], q[0], 0.86), lerp(hc[1], q[1], 0.86)); P.ribs.lineTo(q[0], q[1]);
      });
      P.stars = [new Path2D(), new Path2D()];         // the same stars every time: drawn from the seed
      var sr = new root.TGRandom(String(plan.seed)).fork("town-map/stars"), b = plan.bounds, nS = 260;
      for (i = 0; i < nS; i++) {
        var x = lerp(b[0], b[2], sr.below(10000) / 10000), y = lerp(b[1], b[3], sr.below(10000) / 10000), r = (sr.between(4, 14) / 10) * (b[2] - b[0]) / 1000;
        var path = P.stars[i % 2]; path.moveTo(x + r, y); path.arc(x, y, r, 0, 6.283185307179586);
      }
    }
    plan._byId = {};
    plan.buildings.forEach(function (b) { plan._byId[b.id] = b; });
    plan._paths = P;
    return P;
  }
  // the theme a plan is drawn with: a station's keys replace the town ones
  function themeFor(plan, theme) {
    theme = theme || THEMES.colorful;
    if (plan.layout !== "station" || !theme.station) return theme;
    var t = {}, k;
    for (k in theme) if (k !== "station") t[k] = theme[k];
    for (k in theme.station) t[k] = theme.station[k];
    return t;
  }
  function widths(plan) { return plan.layout === "station" ? STATION_WIDTH : WIDTH; }
  // the first view on screen: the built-up area and a small margin (a station keeps its whole map, docks and all)
  var FRAME_MARGIN = { village: 45, town: 60, city: 75, metropolis: 90 };
  function townFrame(plan) {
    var B = plan.bounds;
    if (plan.layout === "station" || !plan.blocks || !plan.blocks.length) return B.slice();
    // the 3rd..97th share of the houses each way (7th..93rd in a road town), so a road town's thin tails along the road don't set the zoom
    var xs = [], ys = [];
    plan.buildings.forEach(function (h) { var c = centroid(h.poly); xs.push(c[0]); ys.push(c[1]); });
    if (xs.length < 30) plan.blocks.forEach(function (b) { b.poly.forEach(function (q) { xs.push(q[0]); ys.push(q[1]); }); });
    function num(a, b) { return a - b; }
    xs.sort(num); ys.sort(num);
    var cut = plan.layout === "road" ? 0.07 : 0.03, lo = Math.floor((xs.length - 1) * cut), hi = Math.ceil((xs.length - 1) * (1 - cut));
    var x0 = xs[lo], x1 = xs[hi], y0 = ys[lo], y1 = ys[hi];
    function add(q) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
    if (plan.square && plan.square.poly) plan.square.poly.forEach(add);
    var m = FRAME_MARGIN[plan.size] || 60;
    return [Math.max(B[0], x0 - m), Math.max(B[1], y0 - m), Math.min(B[2], x1 + m), Math.min(B[3], y1 + m)];
  }
  function fitView(plan, w, h, pad, box) {
    var b = box || plan.bounds, bw = b[2] - b[0], bh = b[3] - b[1], scale = Math.min((w - 2 * (pad || 0)) / bw, (h - 2 * (pad || 0)) / bh);
    return { scale: scale, x: (b[0] + b[2]) / 2 - w / 2 / scale, y: (b[1] + b[3]) / 2 - h / 2 / scale };
  }
  function draw(ctx, plan, view, theme, opts) {
    opts = opts || {};
    theme = themeFor(plan, theme);
    var P = paths(plan), WD = widths(plan), dpr = view.dpr || 1, s = view.scale, W = ctx.canvas.width, H = ctx.canvas.height;
    var px = 1 / s;                                   // one screen pixel, in feet
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = (theme.grounds && theme.grounds[plan.biome]) || theme.ground;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, -view.x * s * dpr, -view.y * s * dpr);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    var i;
    if (P.hull) {                                     // a station: stars, then the hull, plated
      if (theme.stars) { ctx.fillStyle = theme.stars[0]; ctx.fill(P.stars[0]); ctx.fillStyle = theme.stars[1]; ctx.fill(P.stars[1]); }
      ctx.fillStyle = theme.hull; ctx.fill(P.hull);
      ctx.strokeStyle = theme.hullRib; ctx.lineWidth = 1.2 * px; ctx.stroke(P.ribs);
      ctx.strokeStyle = theme.hullEdge; ctx.lineWidth = theme.hullEdgePx * px; ctx.stroke(P.hull);
    }
    for (i = 0; i < 6; i++) { ctx.fillStyle = theme.fields[i % theme.fields.length]; ctx.fill(P.fields[i]); }
    if (theme.furrow && s > 0.35) { ctx.strokeStyle = theme.furrow; ctx.lineWidth = 1.2 * px; ctx.stroke(P.furrows); }
    if (theme.fieldEdgePx) { ctx.strokeStyle = theme.fieldEdge; ctx.lineWidth = theme.fieldEdgePx * px; for (i = 0; i < 6; i++) ctx.stroke(P.fields[i]); }
    // roads: edges first, then the fill, so crossings join cleanly
    ["street", "ring", "main"].forEach(function (k) {
      ctx.strokeStyle = theme.road[k][1]; ctx.lineWidth = WD[k] + 2 * (k === "street" ? theme.streetEdge : theme.roadEdge); ctx.stroke(P.roads[k]);
    });
    ["street", "ring", "main"].forEach(function (k) { ctx.strokeStyle = theme.road[k][0]; ctx.lineWidth = WD[k]; ctx.stroke(P.roads[k]); });
    ctx.fillStyle = theme.square; ctx.fill(P.square);
    if (P.hull) { ctx.strokeStyle = theme.squareEdge; ctx.lineWidth = 1.5 * px; ctx.stroke(P.square); }
    ctx.fillStyle = theme.block; ctx.fill(P.blocks);
    ctx.fillStyle = theme.park; ctx.fill(P.parks);
    if (theme.blockEdge) { ctx.strokeStyle = theme.blockEdge; ctx.lineWidth = 0.8 * px; ctx.stroke(P.blocks); ctx.stroke(P.parks); }
    drawTrees(ctx, plan, theme, px);
    if (theme.shadow) {
      ctx.save(); ctx.translate(theme.shadow[0], theme.shadow[1]); ctx.fillStyle = theme.shadow[2]; ctx.fill(P.all); ctx.restore();
    }
    for (i = 0; i < TONES; i++) { ctx.fillStyle = theme.roofs[i % theme.roofs.length]; ctx.fill(P.tones[i]); }
    if (s > 0.45) { ctx.strokeStyle = theme.ridge; ctx.lineWidth = theme.ridgePx * px; ctx.stroke(P.ridges); }
    ctx.strokeStyle = theme.roofEdge; ctx.lineWidth = theme.roofEdgePx * px; ctx.stroke(P.all);
    drawLandmarks(ctx, plan, theme, px);
    // shops: their buildings in the shop's color, the chosen one ringed
    plan.shops.forEach(function (sh) {
      var b = plan._byId[sh.building]; if (!b) return;
      var path = new Path2D(); polyPath(path, b.poly);
      ctx.fillStyle = theme.shop[sh.kind] || theme.shop.other; ctx.fill(path);
      ctx.strokeStyle = theme.roofEdge; ctx.lineWidth = 1.2 * px; ctx.stroke(path);
      if (opts.selected === sh.n) { ctx.strokeStyle = theme.highlight; ctx.lineWidth = 4 * px; ctx.stroke(path); }
    });
    // marks in screen pixels
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    function scr(p) { return [(p[0] - view.x) * s, (p[1] - view.y) * s]; }
    // the marks, spread apart where they would cover each other (a thin line back to the spot when one moves)
    var small = W / dpr < 520, marks = [];
    plan.landmarks.forEach(function (lm) {
      var q = scr(lm.at); if (lm.circle) q = [q[0] + 12, q[1] - 12];
      marks.push({ lm: lm, o: scr(lm.at), x: q[0], y: q[1], r: small ? 8 : 10 });
    });
    plan.shops.forEach(function (sh) {
      var q = scr(sh.at);
      marks.push({ sh: sh, o: q, x: q[0], y: q[1], r: theme.badgePx * (small ? 0.85 : 1) + (sh.n >= 10 ? 1.5 : 0) + (opts.selected === sh.n ? 6 : 2) });
    });
    for (var it = 0; it < 12; it++) {
      var movedAny = false;
      for (var a = 0; a < marks.length; a++) for (var b = a + 1; b < marks.length; b++) {
        var A = marks[a], B = marks[b], dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy), need = A.r + B.r + 1;
        if (d >= need) continue;
        if (d < 0.01) { dx = (b % 2 ? 1 : -1); dy = (b % 3) - 1; d = Math.sqrt(dx * dx + dy * dy) || 1; }
        var push = (need - d) / 2, ux = dx / d, uy = dy / d;
        A.x -= ux * push; A.y -= uy * push; B.x += ux * push; B.y += uy * push; movedAny = true;
      }
      if (!movedAny) break;
    }
    ctx.strokeStyle = theme.ink; ctx.lineWidth = 1;
    marks.forEach(function (m) {
      if (Math.abs(m.x - m.o[0]) + Math.abs(m.y - m.o[1]) > m.r * 0.9) { ctx.beginPath(); ctx.moveTo(m.o[0], m.o[1]); ctx.lineTo(m.x, m.y); ctx.stroke(); }
    });
    var hits = {};
    marks.forEach(function (m) {
      if (!m.lm) return;
      var h = small ? 7 : 8;
      ctx.fillStyle = theme.markFill; ctx.strokeStyle = theme.markRing; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.rect(m.x - h, m.y - h, 2 * h, 2 * h); ctx.fill(); ctx.stroke();
      ctx.fillStyle = theme.markText; ctx.font = theme.markFont; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(m.lm.mark, m.x, m.y + 0.5);
    });
    var sel = null;
    marks.forEach(function (m) {
      if (!m.sh) return;
      hits[m.sh.n] = [m.x, m.y];
      if (opts.selected === m.sh.n) { sel = m; return; }
      badge(ctx, [m.x, m.y], m.sh, theme, false, small);
    });
    if (sel) badge(ctx, [sel.x, sel.y], sel.sh, theme, true, small);
    plan._marks = { view: view, at: hits };
    if (!opts.bare) furniture(ctx, plan, view, theme, W / dpr, H / dpr);
  }
  function badge(ctx, q, sh, theme, on, small) {
    var r = theme.badgePx * (small ? 0.85 : 1) + (sh.n >= 10 ? 1.5 : 0) + (on ? 3 : 0);
    if (on) { ctx.beginPath(); ctx.arc(q[0], q[1], r + 5, 0, 6.283185307179586); ctx.fillStyle = theme.highlight; ctx.fill();
              ctx.lineWidth = 1.5; ctx.strokeStyle = theme.highlightEdge; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, 6.283185307179586);
    ctx.fillStyle = theme.shop[sh.kind] || theme.shop.other; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = theme.badgeRing; ctx.stroke();
    ctx.fillStyle = theme.badgeText; ctx.font = theme.badgeFont; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(sh.n), q[0], q[1] + 0.5);
  }
  function drawTrees(ctx, plan, theme, px) {
    var dark = new Path2D(), body = new Path2D(), light = new Path2D();
    plan.trees.forEach(function (t) {
      dark.moveTo(t[0] + t[2] + 1.5, t[1] + 1.5); dark.arc(t[0] + 1.5, t[1] + 1.5, t[2], 0, 6.283185307179586);
      body.moveTo(t[0] + t[2], t[1]); body.arc(t[0], t[1], t[2], 0, 6.283185307179586);
      light.moveTo(t[0] - t[2] * 0.25 + t[2] * 0.45, t[1] - t[2] * 0.3); light.arc(t[0] - t[2] * 0.25, t[1] - t[2] * 0.3, t[2] * 0.45, 0, 6.283185307179586);
    });
    ctx.fillStyle = theme.treeDark; ctx.fill(dark);
    ctx.fillStyle = theme.tree; ctx.fill(body);
    if (theme.treeLight) { ctx.fillStyle = theme.treeLight; ctx.fill(light); }
    if (theme.key === "parchment") { ctx.strokeStyle = theme.treeDark; ctx.lineWidth = 0.9 * px; ctx.stroke(body); }
  }
  function drawLandmarks(ctx, plan, theme, px) {
    plan.landmarks.forEach(function (lm) {
      if (lm.kind === "park") return;
      if (lm.kind === "market") {
        lm.polys.forEach(function (p, k) {
          var path = new Path2D(); polyPath(path, p);
          ctx.fillStyle = theme.landmark.market[k % theme.landmark.market.length]; ctx.fill(path);
          ctx.strokeStyle = theme.landmarkEdge; ctx.lineWidth = 0.8 * px; ctx.stroke(path);
        });
        return;
      }
      if (lm.circle) {
        var c = lm.circle;
        ctx.beginPath(); ctx.arc(c[0], c[1], c[2], 0, 6.283185307179586); ctx.fillStyle = theme.well[0]; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = theme.well[1]; ctx.stroke();
        return;
      }
      var path = new Path2D();
      lm.polys.forEach(function (p) { polyPath(path, p); });
      if (theme.shadow) { ctx.save(); ctx.translate(theme.shadow[0] * 1.5, theme.shadow[1] * 1.5); ctx.fillStyle = theme.shadow[2]; ctx.fill(path); ctx.restore(); }
      ctx.fillStyle = theme.landmark[lm.kind] || theme.roofs[0]; ctx.fill(path);
      ctx.strokeStyle = theme.landmarkEdge; ctx.lineWidth = 1.4 * px; ctx.stroke(path);
    });
  }
  // the compass and the scale bar, in screen pixels
  function furniture(ctx, plan, view, theme, w, h) {
    var s = view.scale, step = [10, 25, 50, 100, 200, 250, 500, 1000], ft = step[0];
    for (var i = 0; i < step.length; i++) if (step[i] * s <= Math.min(140, w * 0.3)) ft = step[i];
    var len = ft * s, x = 14, y = h - 18;
    ctx.fillStyle = theme.paper; ctx.fillRect(x - 6, y - 20, len + 60, 30);
    ctx.strokeStyle = theme.ink; ctx.fillStyle = theme.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + len, y); ctx.lineTo(x + len, y - 4); ctx.stroke();
    ctx.font = theme.uiFont; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(ft + " ft", x + len + 6, y + 1);
    var cx = w - 26, cy = 30;
    ctx.fillStyle = theme.paper; ctx.beginPath(); ctx.arc(cx, cy, 19, 0, 6.283185307179586); ctx.fill();
    ctx.fillStyle = theme.ink; ctx.beginPath(); ctx.moveTo(cx, cy - 15); ctx.lineTo(cx + 5, cy + 2); ctx.lineTo(cx, cy - 1); ctx.lineTo(cx - 5, cy + 2); ctx.closePath(); ctx.fill();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = theme.markFont; ctx.fillText("N", cx, cy + 10);
  }

  // a whole-map picture on a fresh canvas: the map, and (opts.legend) the numbered list beside it
  function render(plan, px, theme, opts) {
    opts = opts || {};
    theme = themeFor(plan, theme);
    var legend = opts.legend || null, lw = legend ? Math.round(px * 0.42) : 0, head = opts.title ? 70 : 0;
    var canvas = document.createElement("canvas");
    canvas.width = px + lw; canvas.height = px + head;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = theme.legendBg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    var map = document.createElement("canvas");
    map.width = px; map.height = px;
    var view = fitView(plan, px, px, 0);
    draw(map.getContext("2d"), plan, { scale: view.scale, x: view.x, y: view.y, dpr: 1 }, theme, { selected: opts.selected });
    ctx.drawImage(map, 0, head);
    if (opts.title) {
      ctx.fillStyle = theme.legendInk; ctx.font = theme.titleFont; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(opts.title, 24, head / 2);
      if (opts.subtitle) { ctx.font = theme.legendFont; ctx.textAlign = "right"; ctx.fillText(opts.subtitle, canvas.width - 24, head / 2); }
    }
    if (legend) {
      var x = px + 24, y = head + 34, line = 26, maxW = lw - 40;
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      legend.forEach(function (row) {
        if (y > canvas.height - 20) return;
        if (row.heading != null) {                  // a heading row; an empty one is a blank line
          if (row.heading) { ctx.font = theme.legendBold; ctx.fillStyle = theme.legendInk; ctx.fillText(row.heading, x, y); }
          y += line; return;
        }
        if (row.n) { badge(ctx, [x + 11, y], { n: row.n, kind: row.kind }, theme, false); ctx.textAlign = "left"; }
        else {
          ctx.fillStyle = theme.markFill; ctx.strokeStyle = theme.markRing; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.rect(x + 3, y - 8, 16, 16); ctx.fill(); ctx.stroke();
          ctx.fillStyle = theme.markText; ctx.font = theme.markFont; ctx.textAlign = "center"; ctx.fillText(row.mark, x + 11, y + 0.5); ctx.textAlign = "left";
        }
        ctx.font = theme.legendFont; ctx.fillStyle = theme.legendInk;
        var text = row.text;
        while (text.length > 4 && ctx.measureText(text).width > maxW - 34) text = text.slice(0, -2);
        if (text !== row.text) text = text.replace(/\s+\S*$/, "") + "…";
        ctx.fillText(text, x + 30, y);
        y += line;
      });
    }
    return canvas;
  }

  // the shop or landmark under a screen point (CSS pixels), for clicks on the map
  function hit(plan, view, x, y, theme) {
    theme = themeFor(plan, theme);
    var s = view.scale, best = null, bestD = (theme.badgePx + 6) * (theme.badgePx + 6);
    var laid = plan._marks && plan._marks.view.scale === view.scale && plan._marks.view.x === view.x && plan._marks.view.y === view.y ? plan._marks.at : null;
    plan.shops.forEach(function (sh) {
      var q = laid && laid[sh.n] ? laid[sh.n] : [(sh.at[0] - view.x) * s, (sh.at[1] - view.y) * s];
      var dx = q[0] - x, dy = q[1] - y, d2 = dx * dx + dy * dy;
      if (d2 <= bestD) { bestD = d2; best = sh.n; }
    });
    if (best) return best;
    paths(plan);
    var fx = x / s + view.x, fy = y / s + view.y;
    for (var i = 0; i < plan.shops.length; i++) {
      var b = plan._byId[plan.shops[i].building];
      if (b && inside(b.poly, fx, fy)) return plan.shops[i].n;
    }
    return 0;
  }

  // the plan as saved data: without the drawing caches
  function toJSON(plan) {
    var out = {};
    for (var key in plan) if (Object.prototype.hasOwnProperty.call(plan, key) && key.charAt(0) !== "_") out[key] = plan[key];
    return out;
  }

  root.TGTownMap = { FORMAT: FORMAT, VERSION: VERSION, MAP_VERSION: MAP_VERSION, SIZES: SIZES, THEMES: THEMES, WIDTH: WIDTH,
                     STATION_WIDTH: STATION_WIDTH, LAYOUTS: LAYOUTS, LAND: LAND, HULLS: HULLS, LAYOUT_LABEL: LAYOUT_LABEL, LANDMARK_LABEL: LANDMARK_LABEL, themeFor: themeFor, plan: plan, draw: draw, render: render, fitView: fitView, townFrame: townFrame, hit: hit, toJSON: toJSON };
})(typeof window !== "undefined" ? window : this);
