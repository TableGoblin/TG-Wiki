/* The rules of the 17 dice games. No page here and no storage. Play money only. */
(function (root) {
  'use strict';
  var TAVERN = 'tavern', HOUSE = 'house', WIN = 'win', LOSE = 'lose', TIE = 'tie', SIGNED = 'signed';
  var EVEN = [2, 1], NOTHING = [0, 1], HALF = [1, 2], ONE = [1, 1];
  var LIMBS = ['left hand', 'right hand', 'left foot', 'right foot'];

  // ---- small things
  function fair() {                                       // the browser's own random numbers, every face equally likely
    return {
      randint: function (low, high) {
        var n = high - low + 1, box = new Uint32Array(1), top = Math.floor(4294967296 / n) * n;
        do { root.crypto.getRandomValues(box); } while (box[0] >= top);
        return low + box[0] % n;
      },
      shuffle: function (list) {
        for (var i = list.length - 1; i > 0; i--) { var j = this.randint(0, i), t = list[i]; list[i] = list[j]; list[j] = t; }
      }
    };
  }
  function roll(rng, count, low, high) { var out = []; for (var i = 0; i < count; i++) out.push(rng.randint(low, high)); return out; }
  function sum(list) { return list.reduce(function (a, b) { return a + b; }, 0); }
  function nums(list) { return list.join(', '); }
  function has(list, x) { return list.indexOf(x) !== -1; }
  function count(list, x) { return list.filter(function (y) { return y === x; }).length; }
  function cmp(a, b) {                                     // numbers, or lists of numbers compared left to right
    if (!Array.isArray(a)) return a - b;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  }
  function compare(mine, other) { var c = cmp(mine, other); return c > 0 ? [WIN, EVEN] : c < 0 ? [LOSE, NOTHING] : [TIE, ONE]; }
  function mix(rng, options) {                             // one of [[choice, chance]], the chances in thousandths
    var at = rng.randint(1, sum(options.map(function (o) { return o[1]; })));
    for (var i = 0; i < options.length; i++) { at -= options[i][1]; if (at <= 0) return options[i][0]; }
    return options[options.length - 1][0];
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }
  function yes() { return true; }
  function no() { return false; }

  // ---- the base: a hand with nothing to decide
  var BASE = {
    forms: [TAVERN, HOUSE], share: true,
    turns: no, pot: no, versus: yes, npcFirst: no,
    oneRoll: function (form) { return form === TAVERN && this.versus(form); },
    dealNpc: function (rng, form) { return this.deal(rng, form); },
    face: function () {},
    choices: function () { return []; },
    prompt: function () { return ''; },
    note: function () { return ''; },
    auto: function (hand, rng, form) { while (this.choices(hand, form).length) this.play(hand, this.best(hand, form), rng, form); return hand; },
    line: function (other, form, host) { return host + ': ' + this.show(other, form); }
  };
  var GAMES = {};
  function game(key, own) { var g = Object.create(BASE); Object.keys(own).forEach(function (k) { g[k] = own[k]; }); g.key = key; GAMES[key] = g; return g; }

  // ---- tens: Cairn
  game('cairn', {
    deal: function (rng) { return { d: roll(rng, 3, 1, 10), done: false }; },
    score: function (hand) { var t = sum(hand.d); return t <= 21 ? t : 0; },
    choices: function (hand) {
      return hand.done ? [] : [[0, 'Keep them']].concat(hand.d.map(function (d, i) { return [i + 1, 'Reroll the ' + d]; }));
    },
    play: function (hand, code, rng) {
      if (code) { var i = code - 1; hand.was = hand.d[i]; hand.d[i] = rng.randint(1, 10); hand.new = i; }
      hand.done = true;
    },
    best: function (hand) {
      var t = sum(hand.d);
      if (t > 21) return hand.d.indexOf(Math.max.apply(null, hand.d)) + 1;
      return t <= 16 ? hand.d.indexOf(Math.min.apply(null, hand.d)) + 1 : 0;
    },
    show: function (hand) {
      var text = nums(hand.d), t = sum(hand.d);
      if ('was' in hand) text += ' (the ' + hand.was + ' rerolled into ' + hand.d[hand.new] + ')';
      return text + ' = **' + t + '**' + (t > 21 ? (hand.done ? ', the cairn falls' : ', over 21') : '');
    },
    judge: function (mine, other) { return compare(this.score(mine), this.score(other)); }
  });

  // ---- twenties: Hands and Feet
  game('hands-feet', {
    share: false, PAYS: { 2: [5, 4], 3: [5, 2], 4: [10, 1] }, BACK: { 2: '1¼ times', 3: '2½ times', 4: '10 times' },
    versus: function (form) { return form === TAVERN; },
    limb: function (r) { return Math.floor((r - 1) / 5); },
    deal: function (rng) { return { d: [rng.randint(1, 20)], done: false, lost: false }; },
    choices: function (hand, form) {
      var n = hand.d.length;
      if (hand.done) return [];
      if (n < 2) return [[1, 'Roll again']];
      return [[0, 'Stop on ' + n + (form === HOUSE ? ' (take ' + this.BACK[n] + ' your bet)' : '')], [1, 'Roll again']];
    },
    play: function (hand, code, rng) {
      if (code === 0) { hand.done = true; return; }
      var r = rng.randint(1, 20);
      hand.lost = has(hand.d.map(this.limb), this.limb(r));
      hand.d.push(r);
      hand.done = hand.lost || hand.d.length === 4;
    },
    best: function (hand, form) {
      var n = hand.d.length;
      if (n < 2) return 1;
      if (form === HOUSE) return 0;
      return n === 3 || hand.d[n - 1] >= 16 ? 0 : 1;
    },
    show: function (hand) {
      var self = this, got = hand.lost ? hand.d.slice(0, -1) : hand.d, last = hand.d[hand.d.length - 1];
      var text = got.map(function (r) { return r + ' (' + LIMBS[self.limb(r)] + ')'; }).join(', ');
      return text + (hand.lost ? ', then ' + last + ': the ' + LIMBS[this.limb(last)] + ' again, **run lost**' : ' = **' + got.length + '**');
    },
    score: function (hand) { return hand.lost ? [0, 0] : [hand.d.length, hand.d[hand.d.length - 1]]; },
    judge: function (mine, other, form) {
      if (form === TAVERN) return compare(this.score(mine), this.score(other));
      return mine.lost ? [LOSE, NOTHING] : [WIN, this.PAYS[mine.d.length]];
    }
  });

  // ---- eights: Louder
  game('louder', {
    MOST: 12,
    turns: function (form) { return form === TAVERN; }, pot: function (form) { return form === TAVERN; }, npcFirst: yes,
    pickFrom: function (marks, n, past) { for (var i = 0; i < marks.length; i++) if (n <= marks[i][0]) return marks[i][1]; return past; },
    diceFor: function (last) { return this.pickFrom([[1, 1], [5, 2], [9, 3], [14, 4], [18, 5], [23, 6], [28, 7], [33, 8], [37, 9], [42, 10], [46, 11]], last, 12); },
    diceOnce: function (beat) { return this.pickFrom([[6, 2], [10, 3], [15, 4], [19, 5]], beat, 6); },
    counts: function () { var out = []; for (var n = 1; n <= this.MOST; n++) out.push([n, n + 'd8']); return out; },
    face: function (hand, other) { hand.beat = sum(other.d); },
    deal: function () { return { d: [], done: false }; },
    dealNpc: function (rng) { return { d: roll(rng, 3, 2, 8), done: true }; },
    choices: function (hand) { return hand.done ? [] : this.counts(); },
    play: function (hand, code, rng) { hand.d = roll(rng, code, 1, 8); hand.done = true; },
    best: function (hand) { return this.diceOnce(hand.beat || 0); },
    croak: function (dice) {
      if (has(dice, 1)) return nums(dice) + ': **the voice cracks**';
      return dice.length > 1 ? nums(dice) + ' = **' + sum(dice) + '**' : '**' + sum(dice) + '**';
    },
    show: function (hand) { return hand.d.length ? this.croak(hand.d) : ''; },
    judge: function (mine, other) { return !has(mine.d, 1) && sum(mine.d) > sum(other.d) ? [WIN, EVEN] : [LOSE, NOTHING]; },
    start: function (rng, order) { order = order.slice(); rng.shuffle(order); return { order: order, at: 0, last: 0, out: [] }; },
    turnChoices: function () { return this.counts(); },
    turnBest: function (turn) { return this.diceFor(turn.last); },
    turnPlay: function (turn, code, rng) {
      var who = turn.order[turn.at], dice = roll(rng, code, 1, 8), text = this.croak(dice);
      if (has(dice, 1) || sum(dice) <= turn.last) {
        turn.out.push(who);
        if (!has(dice, 1)) text += ', not above ' + turn.last + ': **out**';
      } else turn.last = sum(dice);
      if (this.winner(turn) === null) do { turn.at = (turn.at + 1) % turn.order.length; } while (has(turn.out, turn.order[turn.at]));
      return text;
    },
    winner: function (turn) { var left = turn.order.filter(function (w) { return !has(turn.out, w); }); return left.length === 1 ? left[0] : null; },
    turnShow: function (turn) { return turn.last ? 'Beat **' + turn.last + '**.' : 'First croak: anything but a 1.'; }
  });

  // ---- nines: Fine Print
  game('fine-print', {
    share: false, OFFERS: { 1: [3, 4], 2: [1, 2] }, versus: no,
    deal: function (rng) { return { d: [rng.randint(1, 9)], done: false, signed: false }; },
    choices: function (hand) { return hand.done ? [] : [[0, 'Sign: ' + { 1: 'three quarters', 2: 'half' }[hand.d.length] + ' back'], [1, 'Keep rolling']]; },
    play: function (hand, code, rng) {
      if (code === 0) { hand.signed = hand.done = true; return; }
      hand.d.push(rng.randint(1, 9));
      hand.done = hand.d.length === 3;
    },
    best: function (hand) { return hand.d.length === 1 ? (hand.d[0] <= 4 ? 0 : 1) : (sum(hand.d) >= 10 ? 1 : 0); },
    show: function (hand) { return nums(hand.d) + (hand.d.length > 1 ? ' = **' + sum(hand.d) + '**' : '') + (hand.signed ? ', and signs' : ''); },
    judge: function (mine) {
      if (mine.signed) return [SIGNED, this.OFFERS[mine.d.length]];
      return sum(mine.d) >= 17 ? [WIN, EVEN] : [LOSE, NOTHING];
    }
  });

  // ---- elevens: Two Heads
  game('two-heads', {
    deal: function (rng) { return { d: roll(rng, 2, 1, 11), done: false }; },
    choices: function (hand) { return hand.done ? [] : [[0, 'Keep them']].concat(hand.d.map(function (d, i) { return [i + 1, 'Reroll the ' + d]; })); },
    play: function (hand, code, rng) {
      if (code) { hand.was = hand.d[code - 1]; hand.new = code - 1; hand.d[code - 1] = rng.randint(1, 11); }
      hand.done = true;
    },
    best: function (hand) {
      var a = hand.d[0], b = hand.d[1];
      if (Math.abs(a - b) < 3) return 0;
      return Math.abs(a - 6) <= Math.abs(b - 6) ? 2 : 1;
    },
    gap: function (hand) { return Math.abs(hand.d[0] - hand.d[1]); },
    show: function (hand) {
      return nums(hand.d) + ('was' in hand ? ' (the ' + hand.was + ' rerolled into ' + hand.d[hand.new] + ')' : '') + ', **' + this.gap(hand) + '** apart';
    },
    judge: function (mine, other) { return compare(-this.gap(mine), -this.gap(other)); }
  });

  // ---- fours: Four Seasons, Full Pack
  game('four-seasons', {
    deal: function (rng) { return { d: roll(rng, 4, 1, 4) }; },
    score: function (hand) { return hand.d.slice().sort().join('') === '1234' ? [1, 0] : [0, sum(hand.d)]; },
    show: function (hand) { return nums(hand.d) + ' = ' + (this.score(hand)[0] ? '**a full year**' : '**' + sum(hand.d) + '**'); },
    judge: function (mine, other) { return compare(this.score(mine), this.score(other)); }
  });
  game('full-pack', {
    share: false, oneRoll: yes,
    deal: function () { return {}; },
    pack: function (rng) {
      var throws = [], kept = [];
      while (throws.length < 3 && kept.length < 4) {
        var r = roll(rng, 4 - kept.length, 1, 4);
        throws.push(r);
        if (throws.length === 1 && count(r, r[0]) === 4) return { throws: throws, kept: 0 };
        r.forEach(function (d) { if (!has(kept, d)) kept.push(d); });
      }
      return { throws: throws, kept: kept.length };
    },
    score: function (pack) { return [pack.kept, pack.kept === 4 ? -pack.throws.length : 0]; },
    dealNpc: function (rng, form) {
      var mine = [this.pack(rng)], theirs = form === TAVERN ? [this.pack(rng)] : [];
      while (theirs.length && cmp(this.score(mine[mine.length - 1]), this.score(theirs[theirs.length - 1])) === 0) {
        mine.push(this.pack(rng)); theirs.push(this.pack(rng));
      }
      return { party: mine, them: theirs };
    },
    text: function (pack) {
      var t = pack.throws.map(nums).join(', then ');
      if (!pack.kept) return t + ': **a lone wolf**';
      return t + ': ' + (pack.kept === 4 ? '**the pack is full**' : '**' + pack.kept + ' of 4**');
    },
    show: function () { return ''; },
    line: function (other, form, host) {
      var self = this;
      return other.party.map(function (mine, i) {
        return (i ? 'Even, so both throw again. ' : '') + 'The party\'s pack: ' + self.text(mine) + (other.them.length ? ' · ' + host + ': ' + self.text(other.them[i]) : '');
      }).slice(-4).join('\n');
    },
    judge: function (mine, other, form) {
      var pack = other.party[other.party.length - 1];
      if (form === TAVERN) return compare(this.score(pack), this.score(other.them[other.them.length - 1]));
      return pack.kept !== 4 ? [LOSE, NOTHING] : [WIN, pack.throws.length === 1 ? [3, 1] : EVEN];
    }
  });

  // ---- fives: Rope Bridge
  function fits(planks, r) {
    return [0, 1, 2, 3, 4].filter(function (i) {
      if (planks[i]) return false;
      var left = planks.slice(0, i).filter(Boolean), right = planks.slice(i + 1).filter(Boolean);
      return Math.max.apply(null, left.concat(0)) <= r && r <= Math.min.apply(null, right.concat(9));
    });
  }
  function laid(planks, i, r) { var next = planks.slice(); next[i] = r; return next; }
  var known = {};
  function crossing(planks) {                              // the chance a bridge laid this far gets finished by good play
    var k = planks.join('');
    if (k in known) return known[k];
    if (planks.every(Boolean)) return (known[k] = 1);
    var total = 0, lost = 0;                               // added up as the bot's own sum() does, so equal spots are picked alike
    for (var r = 1; r <= 5; r++) {
      var x = Math.max.apply(null, fits(planks, r).map(function (i) { return crossing(laid(planks, i, r)); }).concat(0)), t = total + x;
      lost += Math.abs(total) >= Math.abs(x) ? (total - t) + x : (x - t) + total;
      total = t;
    }
    return (known[k] = (total + lost) / 5);
  }
  game('rope-bridge', {
    share: false,
    versus: function (form) { return form === TAVERN; },
    deal: function (rng) { return { d: [0, 0, 0, 0, 0], roll: rng.randint(1, 5), fell: false }; },
    choices: function (hand) {
      return hand.fell || hand.d.every(Boolean) ? [] : fits(hand.d, hand.roll).map(function (i) { return [i + 1, 'Spot ' + (i + 1)]; });
    },
    play: function (hand, code, rng) {
      hand.d[code - 1] = hand.roll;
      if (hand.d.every(Boolean)) { hand.roll = 0; return; }
      hand.roll = rng.randint(1, 5);
      hand.fell = !fits(hand.d, hand.roll).length;
    },
    best: function (hand) {
      var top = -1, pick = 0;
      fits(hand.d, hand.roll).forEach(function (i) { var c = crossing(laid(hand.d, i, hand.roll)); if (c > top) { top = c; pick = i; } });
      return pick + 1;
    },
    prompt: function (hand, form) { return this.choices(hand, form).length ? 'You roll a **' + hand.roll + '**. Where does it go?' : ''; },
    planks: function (hand) { return hand.d.filter(Boolean).length; },
    show: function (hand) {
      var text = '`[' + hand.d.map(function (p) { return p || '_'; }).join(' ') + ']`';
      if (hand.fell) return text + ', then a ' + hand.roll + ' that fits nowhere: **the bridge falls** at ' + this.planks(hand) + ' planks';
      return text + (hand.d.every(Boolean) ? ', **across**' : '');
    },
    judge: function (mine, other, form) {
      if (form === TAVERN) return compare([this.planks(mine), sum(mine.d)], [this.planks(other), sum(other.d)]);
      return mine.d.every(Boolean) ? [WIN, EVEN] : [LOSE, NOTHING];
    }
  });

  // ---- sixes: The Other Thing
  game('other-thing', {
    share: false, versus: no, RAISES: [0, 1, 9, 11, 101, 102, 103, 105, 106], CALLS: { 3: 500, 7: 170, 8: 920 },
    rank: function (dice) { var a = dice[0], b = dice[1]; return a === b && a !== 4 ? 100 + a : (a !== 4 ? a : 0) + (b !== 4 ? b : 0); },
    deal: function (rng, form) {
      var hand = { d: roll(rng, 2, 1, 6), opp: roll(rng, 2, 1, 6), end: '' };
      if (form === TAVERN) {
        hand.first = rng.randint(1, 2) === 1;
        if (!hand.first) { hand.raised = has(this.RAISES, this.rank(hand.opp)); if (!hand.raised) hand.end = 'small'; }
      }
      return hand;
    },
    choices: function (hand, form) {
      if (hand.end) return [];
      if (form === HOUSE) return [[0, 'Walk away: half your bet back'], [1, 'Stand']];
      return hand.first ? [[0, 'Leave it there'], [1, 'Raise']] : [[0, 'Give up the first half'], [1, 'Match it']];
    },
    prompt: function (hand, form) {
      if (form === HOUSE || !this.choices(hand, form).length) return '';
      return hand.first ? 'You speak first.' : 'They raise. Match it with the other half of your bet, or give up?';
    },
    calls: function (rank, rng) { return rank in this.CALLS ? rng.randint(1, 1000) <= this.CALLS[rank] : rank >= 4 && rank !== 5; },
    play: function (hand, code, rng, form) {
      if (form === HOUSE) hand.end = code ? 'big' : 'walk';
      else if (!hand.first) hand.end = code ? 'big' : 'gave';
      else if (!code) hand.end = 'small';
      else { hand.raised = true; hand.end = this.calls(this.rank(hand.opp), rng) ? 'big' : 'they gave'; }
    },
    best: function (hand, form) {
      var rank = this.rank(hand.d);
      if (form === HOUSE) return rank >= 5 ? 1 : 0;
      if (hand.first) return has(this.RAISES, rank) ? 1 : 0;
      return rank >= 6 || rank === 4 ? 1 : 0;
    },
    dice: function (d) { var r = this.rank(d); return nums(d) + ' (' + (r > 100 ? 'a pair of ' + (r - 100) + 's' : 'worth ' + r) + ')'; },
    show: function (hand) {
      var text = this.dice(hand.d);
      if (!hand.end) return text;
      if (hand.end === 'walk') return text + ', and walks away';
      if (hand.end === 'gave') return text + ', and gives up against a raise';
      if (hand.end === 'they gave') return text + ', raises, and the other side gives up';
      return text + (hand.raised ? ' after a raise' : '') + ' · them: ' + this.dice(hand.opp);
    },
    judge: function (mine, other, form) {
      if (mine.end === 'walk') return [SIGNED, HALF];
      if (mine.end === 'gave') return [LOSE, HALF];
      if (mine.end === 'they gave') return [WIN, [3, 2]];
      var me = this.rank(mine.d), them = this.rank(mine.opp);
      if (me === them) return form === HOUSE ? [LOSE, NOTHING] : [TIE, ONE];
      if (mine.end === 'small') return me > them ? [WIN, [3, 2]] : [LOSE, HALF];
      return me > them ? [WIN, EVEN] : [LOSE, NOTHING];
    }
  });

  // ---- sevens: Seven Voices
  game('seven-voices', {
    oneRoll: yes,
    deal: function () { return {}; },
    word: function (v) { return v <= 3 ? 'no' : v >= 5 ? 'yes' : 'empty'; },
    dealNpc: function (rng) {
      var self = this, votes = roll(rng, 7, 1, 7), first = votes.slice(), said = [];
      ['no', 'yes'].forEach(function (against) {
        var w = votes.map(self.word), i = w.indexOf(against);
        if (i < 0) i = w.indexOf('empty');
        if (i < 0) { said.push(null); return; }
        votes[i] = rng.randint(1, 7);
        said.push([w[i], self.word(votes[i])]);
      });
      return { first: first, votes: votes, said: said };
    },
    tally: function (votes) {
      var w = votes.map(this.word), empty = count(w, 'empty');
      return count(w, 'yes') + ' yes, ' + count(w, 'no') + ' no' + (empty ? ', ' + empty + ' empty' : '');
    },
    show: function () { return ''; },
    line: function (other, form, host) {
      function a(w) { return w === 'empty' ? 'an empty seat' : 'a ' + w; }
      var out = ['The votes: ' + this.tally(other.first) + '.'];
      ['The party\'s', host + '\'s'].forEach(function (who, i) {
        var one = other.said[i];
        if (one && one[0] === one[1]) out.push(who + ' speech changes nothing.');
        else if (one) out.push(who + ' speech turns ' + a(one[0]) + ' into ' + a(one[1]) + '.');
      });
      return out.join(' ') + ' In the end: **' + this.tally(other.votes) + '**';
    },
    judge: function (mine, other) { var w = other.votes.map(this.word); return compare(count(w, 'yes'), count(w, 'no')); }
  });

  // ---- tens: Haggle
  game('haggle', {
    forms: [TAVERN], versus: no,
    BIDS: { 1: [[1, 1000]], 2: [[3, 1000]], 3: [[4, 500], [5, 500]], 4: [[5, 500], [6, 500]], 5: [[7, 1000]], 6: [[8, 500], [9, 500]], 7: [[9, 500], [10, 500]],
      8: [[11, 1000]], 9: [[12, 500], [13, 500]], 10: [[13, 500], [14, 500]] },
    deal: function (rng) { return { d: [rng.randint(1, 10)], opp: rng.randint(1, 10), bid: null }; },
    choices: function (hand) {
      var out = [];
      if (hand.bid === null) for (var n = 1; n <= Math.min(20, hand.d[0] + 10); n++) out.push([n, String(n)]);
      return out;
    },
    prompt: function (hand) { return hand.bid === null ? 'The crate is worth your die and theirs together. What do you bid?' : ''; },
    play: function (hand, code, rng) { hand.bid = code; hand.their = mix(rng, this.BIDS[hand.opp]); },
    best: function (hand) { return Math.floor(hand.d[0] * 3 / 2); },
    net: function (hand) {
      var worth = hand.d[0] + hand.opp;
      return hand.bid === hand.their ? 0 : hand.bid > hand.their ? worth - hand.bid : hand.their - worth;
    },
    show: function (hand) {
      if (hand.bid === null) return '**' + hand.d[0] + '**';
      return 'sees a ' + hand.d[0] + ' and bids ' + hand.bid + ' · them: a ' + hand.opp + ', bids ' + hand.their + ' · the crate is worth **' + (hand.d[0] + hand.opp) + '**'
        + (hand.bid === hand.their ? ', no sale' : '');
    },
    judge: function (mine) { var n = Math.max(-10, Math.min(10, this.net(mine))); return [n > 0 ? WIN : n < 0 ? LOSE : TIE, [10 + n, 10]]; }
  });

  // ---- one throw for every bet: Clean Cut (twelves), Level Scales (threes)
  var CALLED = {
    share: false, oneRoll: yes,
    deal: function () { return { call: null }; },
    prompt: function (hand, form) { return this.choices(hand, form).length ? 'What do you bet on?' : ''; },
    play: function (hand, code) { hand.call = code; },
    open: function (hand) { return 'call' in hand && !hand.call; }
  };
  function called(key, own) { Object.keys(CALLED).forEach(function (k) { if (!(k in own)) own[k] = CALLED[k]; }); return game(key, own); }
  called('clean-cut', {
    INTO: { 2: 'halves', 3: 'thirds', 4: 'quarters', 6: 'sixths', 12: 'twelfths' },
    choices: function (hand) {
      var into = this.INTO;
      return this.open(hand) ? Object.keys(into).map(function (k) { return [Number(k), cap(into[k]) + ' (pays ' + (k - 1) + ' for 1)']; }) : [];
    },
    best: function () { return 2; },
    dealNpc: function (rng) { return { d: roll(rng, 2, 1, 12) }; },
    show: function (hand) { return hand.call ? 'bets on ' + this.INTO[hand.call] : ''; },
    line: function (other) {
      var t = sum(other.d), into = this.INTO;
      if (t === 24) return 'The stone: ' + nums(other.d) + ' = **24, and the roof falls**';
      var even = Object.keys(into).filter(function (k) { return t % k === 0; }).map(function (k) { return into[k]; });
      return 'The stone: ' + nums(other.d) + ' = **' + t + '**, which splits into ' + (even.length ? even.join(', ') : 'nothing even');
    },
    judge: function (mine, other) { var t = sum(other.d); return t < 24 && t % mine.call === 0 ? [WIN, [mine.call, 1]] : [LOSE, NOTHING]; }
  });
  called('level-scales', {
    SIDES: { 1: 'left', 2: 'right', 3: 'level' }, BACK: { 1: [5, 2], 2: [5, 2], 3: [4, 1] },
    choices: function (hand, form) {
      if (!this.open(hand)) return [];
      return form === TAVERN ? [[1, 'Left'], [2, 'Right']] : [[1, 'Left (pays 3 for 2)'], [2, 'Right (pays 3 for 2)'], [3, 'Level (pays 3 for 1)']];
    },
    best: function () { return 1; },
    tip: function (dice) {
      var right = dice.filter(function (d) { return d >= 5; }).length, left = dice.filter(function (d) { return d <= 2; }).length;
      return left > right ? 1 : right > left ? 2 : 3;
    },
    dealNpc: function (rng, form) {
      var rolls = [roll(rng, 4, 1, 6)];
      while (form === TAVERN && this.tip(rolls[rolls.length - 1]) === 3) rolls.push(roll(rng, 4, 1, 6));
      return { rolls: rolls };
    },
    show: function (hand) { return hand.call ? 'bets on ' + this.SIDES[hand.call] : ''; },
    line: function (other) {
      var self = this;
      return 'The scales: ' + other.rolls.slice(-4).map(function (dice) {
        var tip = self.tip(dice);
        return nums(dice) + ': ' + (tip === 3 ? '**level**' : '**the ' + self.SIDES[tip] + ' side is heavier**');
      }).join(', rolled again: ');
    },
    judge: function (mine, other, form) {
      if (this.tip(other.rolls[other.rolls.length - 1]) !== mine.call) return [LOSE, NOTHING];
      return [WIN, form === TAVERN ? EVEN : this.BACK[mine.call]];
    }
  });

  // ---- thirteens: Long Shot
  game('long-shot', {
    share: false, versus: no,
    CALLS: { 1: ['sure', 6, 1, [6, 5]], 2: ['fair', 9, 2, [11, 5]], 3: ['long shot', 12, 5, [15, 2]] },
    GOOD: { '3,0': [[2, 1000]], '2,-5': [[3, 1000]], '2,-4': [[3, 1000]], '2,-3': [[3, 1000]], '2,-2': [[2, 470], [3, 530]], '2,-1': [[2, 1000]], '2,0': [[2, 1000]],
      '2,2': [[1, 470], [2, 530]], '2,3': [[2, 1000]], '1,-5': [[3, 1000]], '1,-4': [[3, 1000]], '1,-3': [[3, 1000]], '1,-2': [[2, 100], [3, 900]], '1,-1': [[2, 1000]],
      '1,1': [[2, 1000]], '1,2': [[1, 510], [3, 490]], '1,3': [[2, 1000]], '1,4': [[2, 1000]] },
    deal: function () { return { me: [], opp: [] }; },
    choices: function (hand, form) {
      if (hand.me.length >= (form === HOUSE ? 1 : 3)) return [];
      var calls = this.CALLS, pays = form === HOUSE ? { 1: 'pays 1 for 5', 2: 'pays 6 for 5', 3: 'pays 13 for 2' } : { 1: '1 point', 2: '2 points', 3: '5 points' };
      return [1, 2, 3].map(function (k) { return [k, cap(calls[k][0]) + ': ' + calls[k][1] + ' or more, ' + pays[k]]; });
    },
    points: function (rounds) { var calls = this.CALLS; return sum(rounds.map(function (r) { return r[1] >= calls[r[0]][1] ? calls[r[0]][2] : 0; })); },
    good: function (left, ahead) { return this.GOOD[left + ',' + ahead] || [[1, 1000]]; },
    play: function (hand, code, rng, form) {
      if (form === TAVERN) {
        var theirs = mix(rng, this.good(3 - hand.opp.length, this.points(hand.opp) - this.points(hand.me)));
        hand.opp.push([theirs, rng.randint(1, 6) + rng.randint(1, 8)]);
      }
      hand.me.push([code, rng.randint(1, 6) + rng.randint(1, 8)]);
    },
    best: function (hand, form) {
      if (form === HOUSE) return 2;
      return this.good(3 - hand.me.length, this.points(hand.me) - this.points(hand.opp)).reduce(function (a, b) { return b[1] > a[1] ? b : a; })[0];
    },
    prompt: function (hand, form) {
      if (!this.choices(hand, form).length) return '';
      if (form === HOUSE) return 'Which do you call?';
      var n = hand.me.length;
      return 'Call ' + (n + 1) + ' of 3. ' + (n ? 'You have ' + this.points(hand.me) + ', they have ' + this.points(hand.opp) + '.' : 'They call in secret too.');
    },
    rounds: function (rounds) { var calls = this.CALLS; return rounds.map(function (r) { return calls[r[0]][0] + ' ' + r[1] + ' ' + (r[1] >= calls[r[0]][1] ? '✓' : '✗'); }).join(', '); },
    show: function (hand, form) {
      if (!hand.me.length) return '';
      if (form === HOUSE) { var c = this.CALLS[hand.me[0][0]]; return 'calls ' + c[0] + ' (' + c[1] + ' or more) and rolls **' + hand.me[0][1] + '**'; }
      return this.rounds(hand.me) + ' = **' + this.points(hand.me) + '** · them: ' + this.rounds(hand.opp) + ' = **' + this.points(hand.opp) + '**';
    },
    judge: function (mine, other, form) {
      if (form === TAVERN) return compare(this.points(mine.me), this.points(mine.opp));
      var c = this.CALLS[mine.me[0][0]];
      return mine.me[0][1] >= c[1] ? [WIN, c[3]] : [LOSE, NOTHING];
    }
  });

  // ---- fourteens: Eat the Moon
  game('eat-moon', {
    turns: yes, MOON: 14, FIRST: 1, SECOND: 2,
    start: function (rng, order, form) {
      order = order.slice();
      if (form === TAVERN) rng.shuffle(order);
      return { order: order, at: 0, left: this.MOON, ask: form === HOUSE, out: [] };
    },
    turnChoices: function (turn) { return turn.ask ? [[1, 'We bite first'], [2, 'They bite first']] : [[4, 'Small bite (d4)'], [8, 'Big bite (d8)']]; },
    turnBest: function (turn) { return turn.ask ? 1 : (turn.left >= 8 && turn.left <= 10) || turn.left === 1 ? 8 : 4; },
    turnPlay: function (turn, code, rng) {
      var who = turn.order[turn.at];
      if (turn.ask) {
        turn.ask = false;
        if (code === 2) { turn.at = (turn.at + 1) % turn.order.length; return 'lets the other side bite first'; }
        return 'bites first';
      }
      var bite = rng.randint(1, code);
      turn.left = Math.max(0, turn.left - bite);
      if (!turn.left) { turn.out.push(who); return 'bites ' + bite + ' (d' + code + '), **the last of the moon**'; }
      turn.at = (turn.at + 1) % turn.order.length;
      return 'bites ' + bite + ' (d' + code + '), leaving ' + turn.left;
    },
    winner: function (turn) { if (!turn.out.length) return null; return turn.order.filter(function (w) { return !has(turn.out, w); })[0]; },
    turnShow: function (turn) { return 'The moon is at **' + turn.left + '**.'; }
  });

  // ---- sixties: Stone Bowl
  game('stone-bowl', {
    forms: [TAVERN], oneRoll: yes, pot: yes,
    GUESSES: [[3, 1], [6, 10], [8, 16], [9, 6], [10, 25], [11, 17], [12, 40], [13, 36], [14, 62], [15, 60], [16, 94], [17, 97], [18, 144], [19, 160], [20, 232]],
    deal: function () { return { guess: null }; },
    dealNpc: function (rng) {
      var shown = roll(rng, 3, 1, 10), hidden = roll(rng, 3, 1, 10);
      return { shown: shown, hidden: hidden, guess: sum(shown) + mix(rng, this.GUESSES) };
    },
    face: function (hand, other) { hand.shown = other.shown.slice(); },
    note: function (other) { return 'The bowl shows ' + nums(other.shown) + ' = **' + sum(other.shown) + '**, and three more dice are covered.'; },
    choices: function (hand) {
      var out = [];
      if (hand.guess === null && hand.shown) for (var n = 3; n <= 30; n++) out.push([sum(hand.shown) + n, String(sum(hand.shown) + n)]);
      return out;
    },
    prompt: function (hand, form) { return this.choices(hand, form).length ? this.note(hand) + ' Closest to the total without going over takes the pot.' : ''; },
    play: function (hand, code) { hand.guess = code; },
    best: function (hand) { return sum(hand.shown) + 15; },
    show: function (hand) { return hand.guess === null ? '' : 'guesses **' + hand.guess + '**'; },
    line: function (other, form, host) {
      return 'The bowl: ' + nums(other.shown) + ' and ' + nums(other.hidden) + ' = **' + sum(other.shown.concat(other.hidden)) + '**' + (host ? ' · ' + host + ' guesses **' + other.guess + '**' : '');
    },
    closest: function (guesses, bowl) {                    // [[who, guess]] -> who takes the pot; nobody when everybody is over
      var total = sum(bowl.shown.concat(bowl.hidden)), near = guesses.filter(function (g) { return g[1] <= total; });
      var top = Math.max.apply(null, near.map(function (g) { return g[1]; }));
      return near.filter(function (g) { return g[1] === top; }).map(function (g) { return g[0]; });
    }
  });

  // ---- twos: On and Off
  game('on-off', {
    share: false, versus: no,
    ANSWER: { '111': '011', '110': '011', '101': '110', '100': '110', '011': '001', '010': '001', '001': '100', '000': '100' },
    SECRET: [['100', 400], ['011', 378], ['010', 222]], PATTERNS: ['111', '110', '101', '100', '011', '010', '001', '000'],
    say: function (p) { return p.split('').map(function (c) { return c === '1' ? 'on' : 'off'; }).join(', '); },
    deal: function () { return { me: null }; },
    choices: function (hand) { var say = this.say; return hand.me ? [] : this.PATTERNS.map(function (p, i) { return [i, cap(say(p))]; }); },
    prompt: function (hand) { return hand.me ? '' : 'Which three in a row will come up first?'; },
    play: function (hand, code, rng, form) {
      hand.me = this.PATTERNS[code];
      hand.opp = form === HOUSE ? this.ANSWER[hand.me] : mix(rng, this.SECRET);
      var rolls = '';
      while (hand.me !== hand.opp && rolls.slice(-3) !== hand.me && rolls.slice(-3) !== hand.opp) rolls += rng.randint(1, 6) % 2 ? '1' : '0';
      hand.d = rolls;
    },
    best: function () { return 3; },
    show: function (hand) {
      if (!hand.me) return '';
      var text = 'picks ' + this.say(hand.me) + ' · them: ' + this.say(hand.opp);
      if (hand.me === hand.opp) return text + ' · the same pattern, so nobody rolls';
      return text + ' · the dice: ' + (hand.d.length > 15 ? '… ' : '') + this.say(hand.d.slice(-15));
    },
    judge: function (mine) {
      if (mine.me === mine.opp) return [TIE, ONE];
      return mine.d.slice(-3) === mine.me ? [WIN, EVEN] : [LOSE, NOTHING];
    }
  });

  // ---------------------------------------------------------------- one player at a table, a round at a time
  var YOU = 1, HOST = 0;

  /* What comes back for a bet: whole coins, rounded down, with the casino's share off the winnings of a game that takes one. */
  function payout(g, form, bet, back, share) {
    var gross = Math.floor(bet * back[0] / back[1]), won = gross - bet;
    if (won > 0 && form === HOUSE && g.share) gross -= Math.floor(won * share / 10);
    return gross;
  }

  /* A round: {game, form, bet, pot (what waited from last round), hand / other / turn, said: [[who, text]], done, result, paid, carry}. */
  function begin(key, form, bet, opts) {
    opts = opts || {};
    var g = GAMES[key], rng = opts.rng || fair();
    var r = { game: key, form: form, bet: bet, pot: opts.pot || 0, share: opts.share === undefined ? 1 : opts.share, host: opts.host || 'The house', hand: null,
      other: null, turn: null, said: [], done: false, result: '', paid: 0, carry: 0, summary: [] };
    if (g.turns(form)) {
      r.turn = g.start(rng, [YOU, HOST], form);
      hostTurns(r, g, rng);
      return r;
    }
    r.hand = g.deal(rng, form);
    if (g.oneRoll(form)) {
      r.other = g.dealNpc(rng, form);
      if (!g.pot(form)) g.auto(r.other, rng, form);
      g.face(r.hand, r.other, form);
    }
    if (g.npcFirst(form)) { r.other = g.dealNpc(rng, form); g.face(r.hand, r.other, form); }
    if (!g.choices(r.hand, form).length) settle(r, g, rng);
    return r;
  }
  function choices(r) {
    var g = GAMES[r.game];
    if (r.done) return [];
    return r.turn ? (r.turn.order[r.turn.at] === YOU ? g.turnChoices(r.turn) : []) : g.choices(r.hand, r.form);
  }
  function good(r) { var g = GAMES[r.game]; return r.turn ? g.turnBest(r.turn) : g.best(r.hand, r.form); }
  function play(r, code, rng) {
    var g = GAMES[r.game];
    rng = rng || fair();
    if (!choices(r).some(function (c) { return c[0] === code; })) return r;
    if (r.turn) { oneTurn(r, g, code, rng); hostTurns(r, g, rng); return r; }
    g.play(r.hand, code, rng, r.form);
    if (!g.choices(r.hand, r.form).length) settle(r, g, rng);
    return r;
  }
  function oneTurn(r, g, code, rng) {
    var who = r.turn.order[r.turn.at];
    r.said.push([who === YOU ? 'You' : r.host, g.turnPlay(r.turn, code, rng), who]);
    var w = g.winner(r.turn);
    if (w === null) return;
    finish(r, w === YOU ? WIN : LOSE, w === YOU ? payout(g, r.form, r.bet, EVEN, r.share) : 0);
  }
  function hostTurns(r, g, rng) { while (!r.done && r.turn.order[r.turn.at] === HOST) oneTurn(r, g, g.turnBest(r.turn), rng); }
  function finish(r, result, paid) { r.result = result; r.paid = paid; r.done = true; }
  function settle(r, g, rng) {
    var mine = g.show(r.hand, r.form);
    if (mine) r.summary.push(['You', mine]);
    if (g.pot(r.form)) {
      r.summary.push(['', g.line(r.other, r.form, r.host)]);
      var all = r.bet * 2 + r.pot, won = g.closest([[YOU, r.hand.guess], [HOST, r.other.guess]], r.other);
      if (!won.length) { r.carry = all; finish(r, 'stays', 0); return; }
      finish(r, won.length === 2 ? TIE : won[0] === YOU ? WIN : LOSE, won.length === 2 ? Math.ceil(all / 2) : won[0] === YOU ? all : 0);
      return;
    }
    if (!r.other && g.versus(r.form)) r.other = g.auto(g.dealNpc(rng, r.form), rng, r.form);
    if (r.other) r.summary.push(['', g.line(r.other, r.form, r.host)]);
    var out = g.judge(r.hand, r.other, r.form);
    finish(r, out[0], payout(g, r.form, r.bet, out[1], r.share));
  }

  root.DiceGames = { GAMES: GAMES, TAVERN: TAVERN, HOUSE: HOUSE, payout: payout, begin: begin, choices: choices, good: good, play: play, fair: fair };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.DiceGames;
})(typeof globalThis !== 'undefined' ? globalThis : this);
