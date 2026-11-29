/* Table Goblin seeded random generator (window.TGRandom). The bot runs the same generator in Python, so a seed typed here gives the
   same result there. Integer math only: xmur3 seeding over the seed's UTF-8 bytes, an sfc32 state, the first 12 outputs discarded.
   fork(label) is an independent stream seeded from seed + "\x1f" + label. No dependencies; ES5 syntax. */
(function (root) {
  "use strict";
  var MAX_BELOW = 1048576;            // 2**20
  var TWO32 = 4294967296;
  var SEED_CHARS = /[^A-Za-z0-9 _\-]/g;
  var FRESH_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

  function utf8(str) {
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var lo = str.charCodeAt(i + 1);
        if (lo >= 0xDC00 && lo <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (lo - 0xDC00); i++; }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function xmur3(bytes) {
    var h = (1779033703 ^ bytes.length) | 0, i;
    for (i = 0; i < bytes.length; i++) {
      h = Math.imul(h ^ bytes[i], 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return h >>> 0;
    };
  }

  function TGRandom(seed) {
    if (!(this instanceof TGRandom)) return new TGRandom(seed);
    this.seed = seed === undefined || seed === null ? "" : String(seed);
    var word = xmur3(utf8(this.seed));
    this.a = word(); this.b = word(); this.c = word(); this.d = word();
    for (var i = 0; i < 12; i++) this.u32();
  }

  TGRandom.prototype.u32 = function () {
    var a = this.a, b = this.b, c = this.c, d = this.d;
    var t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    this.a = a >>> 0; this.b = b >>> 0; this.c = c >>> 0; this.d = d >>> 0;
    return t >>> 0;
  };

  TGRandom.prototype.below = function (n) {
    if (typeof n !== "number" || n !== Math.floor(n) || n < 1 || n > MAX_BELOW) {
      throw new Error("below(n) needs an integer 1 <= n <= 2**20, got " + n);
    }
    return Math.floor((this.u32() * n) / TWO32);
  };

  TGRandom.prototype.between = function (lo, hi) {
    if (hi < lo) throw new Error("between(" + lo + ", " + hi + "): hi is below lo");
    return lo + this.below(hi - lo + 1);
  };

  TGRandom.prototype.chance = function (num, den) { return this.below(den) < num; };

  TGRandom.prototype.pick = function (items) {
    if (!items || !items.length) throw new Error("pick() from an empty list");
    return items[this.below(items.length)];
  };

  TGRandom.prototype.weighted = function (pairs) {
    var total = 0, i, w;
    for (i = 0; i < pairs.length; i++) {
      w = pairs[i][1];
      if (typeof w !== "number" || w !== Math.floor(w) || w < 0) throw new Error("weighted() needs integer weights >= 0, got " + w);
      total += w;
    }
    if (total <= 0) throw new Error("weighted() needs a positive total weight");
    var r = this.below(total);
    for (i = 0; i < pairs.length; i++) {
      if (r < pairs[i][1]) return pairs[i][0];
      r -= pairs[i][1];
    }
    throw new Error("unreachable");
  };

  TGRandom.prototype.shuffle = function (items) {
    var out = items.slice(), i, j, tmp;
    for (i = out.length - 1; i > 0; i--) {
      j = this.below(i + 1);
      tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  };

  TGRandom.prototype.sample = function (items, k) {
    var out = items.slice(), i, j, tmp;
    k = Math.max(0, Math.min(Math.floor(k), out.length));
    for (i = 0; i < k; i++) {
      j = i + this.below(out.length - i);
      tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out.slice(0, k);
  };

  TGRandom.prototype.fork = function (label) { return new TGRandom(this.seed + "\x1f" + String(label)); };

  TGRandom.canonicalSeed = function (value) {
    if (value === undefined || value === null) return "";
    if (value === true || value === false) value = value ? 1 : 0;
    var text = String(value).replace(SEED_CHARS, "").replace(/^\s+|\s+$/g, "");
    return text.slice(0, 40).replace(/^\s+|\s+$/g, "");
  };

  TGRandom.freshSeed = function () {
    var out = "", buf = new Uint32Array(8), i;
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(buf);
    else for (i = 0; i < 8; i++) buf[i] = Math.floor(Math.random() * TWO32);
    for (i = 0; i < 8; i++) out += FRESH_ALPHABET.charAt(buf[i] % FRESH_ALPHABET.length);
    return out;
  };

  root.TGRandom = TGRandom;
})(typeof window !== "undefined" ? window : this);
