/* The dice games page: find a people, read a game, play it. The rules are in dice-games-engine.js, the words in dice-games-data.js.
   Play money only, kept in this tab: nothing is stored or sent. Every screen is a string made by a function here;
   only boot() touches the page. */
(function (root) {
  'use strict';
  var D = root.DiceGames, DATA = root.DICE_GAMES_DATA;
  var START = 500, BETS = [20, 40, 100], FEATURED = ['Sloggak', 'Gikrirak', 'Pakerte', 'Kharmald', 'Eliren'];
  var BY_KEY = {};
  DATA.games.forEach(function (g) { BY_KEY[g.key] = g; });

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>'); }
  function up(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function coins(n) { return n.toLocaleString('en-US') + (n === 1 ? ' coin' : ' coins'); }
  function btn(act, value, label, cls, extra) {
    return '<button type="button" class="dg-btn ' + (cls || '') + '" data-act="' + act + '" data-v="' + esc(value) + '"' + (extra || '') + '>' + label + '</button>';
  }

  // ---------------------------------------------------------------- finding a people
  function find(query, setting) {
    var q = String(query || '').trim().toLowerCase();
    var rows = DATA.peoples.filter(function (p) { return !setting || p.setting.indexOf(setting) !== -1; });
    if (!q) return rows;
    function rank(p) {                                    // a whole word first, then the start of one, then any part of the names
      var words = [p.name, p.people].concat(p.also || []).join(' ').toLowerCase().split(/[^a-z0-9]+/);
      if (words.indexOf(q) !== -1) return 1;
      if (words.some(function (w) { return w.indexOf(q) === 0; })) return 2;
      return q.length > 2 && (p.people + ' ' + p.name).toLowerCase().indexOf(q) !== -1 ? 3 : 0;
    }
    return rows.map(function (p, i) { return [rank(p), i, p]; }).filter(function (r) { return r[0]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (r) { return r[2]; });
  }
  function tag(row) { return row.from === 'guess' ? '<span class="dg-tag">Also play</span>' + (DATA.review ? '<span class="dg-tag guess">' + DATA.review.guess + '</span>' : '')
    : '<span class="dg-tag own">Their own game</span>' + (DATA.review && row.from === 'near' ? '<span class="dg-tag guess">' + DATA.review.near + '</span>' : ''); }
  function peopleCard(p) {
    return '<article class="dg-people"><h3>' + esc(up(p.people)) + '</h3><p class="dg-sub">' + (p.name ? 'They speak ' + esc(p.name) + ' and count' : 'Most count')
      + ' in ' + esc(p.counts) + '.</p><ul>' + p.games.map(function (r) {
        var g = BY_KEY[r.game];
        return '<li><div class="dg-row"><a href="#' + g.key + '" data-act="open" data-v="' + g.key + '">' + esc(g.title) + '</a>' + tag(r) + '</div><p>' + esc(r.why) + ' ' + esc(g.dice) + '.</p>'
          + btn('sit', g.key, 'Play', 'small', ' aria-label="Play ' + esc(g.title) + '"') + '</li>';
      }).join('') + '</ul></article>';
  }
  function foundHtml(query) {
    var q = String(query || '').trim();
    if (!q) return FEATURED.map(function (n) { return peopleCard(DATA.peoples.filter(function (p) { return p.name === n; })[0]); }).join('') + peopleCard(DATA.everyone);
    var got = find(q);
    if (/^(hu|hum|huma|human|humans|people|common|other|others|everyone|anyone)$/i.test(q)) return peopleCard(DATA.everyone);
    if (!got.length) return '<p class="dg-none">Nobody by that name is on the list. Most folk play these:</p>' + peopleCard(DATA.everyone);
    return got.slice(0, 6).map(peopleCard).join('') + (got.length > 6 ? '<p class="dg-none">' + (got.length - 6) + ' more match. Type a little more, or see every people below.</p>' : '');
  }
  function everyHtml(setting) {
    return find('', setting).concat(DATA.everyone).map(function (p) {
      return '<tr><th scope="row">' + esc(up(p.people)) + (p.name ? '<span>' + esc(p.name) + '</span>' : '') + '</th><td>' + esc(up(p.counts)) + '</td><td>' + p.games.map(function (r) {
        return '<a href="#' + r.game + '" data-act="open" data-v="' + r.game + '"' + (r.from === 'guess' ? '' : ' class="own"') + '>' + esc(BY_KEY[r.game].title) + '</a>'
          + (DATA.review && r.from !== 'counting' ? '<sup title="' + DATA.review[r.from] + '">' + (r.from === 'guess' ? '?' : '≈') + '</sup>' : '');
      }).join(', ') + '</td></tr>';
    }).join('');
  }

  // ---------------------------------------------------------------- reading a game
  function formLabel(g, form) { return g.where ? g.where[form] : form === 'tavern' ? 'Tavern' : 'Casino'; }
  function gameHtml(g) {
    var t = g.text, who = DATA.peoples.filter(function (p) { return p.games.some(function (r) { return r.game === g.key; }); });
    var own = who.filter(function (p) { return p.games.some(function (r) { return r.game === g.key && r.from !== 'guess'; }); });
    var also = who.length - own.length;
    return '<details class="dg-game" id="' + g.key + '"><summary><span class="dg-name">' + esc(g.title) + '</span><span class="dg-own">' + esc(g.own) + '</span>'
      + '<span class="dg-facts"><b>' + esc(up(g.dice)) + '</b><span>' + esc(t.kind) + '</span><span>Counts in ' + esc(g.counts) + '</span></span></summary><div class="dg-body">'
      + '<p class="dg-who">From ' + esc(g.people) + '.</p><h4>How to play</h4><ol>' + g.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ol>'
      + (g.tavern ? '<p><b>' + esc(formLabel(g, 'tavern')) + ':</b> ' + esc(g.tavern) + '</p>' : '') + (g.house ? '<p><b>' + esc(formLabel(g, 'house')) + ':</b> ' + esc(g.house) + '</p>' : '')
      + '<h4>Example</h4><p>' + esc(t.example) + '</p><h4>Your odds</h4>' + (t.tavern ? '<p>' + esc(t.tavern) + '</p>' : '') + (t.house ? '<p><b>' + esc(formLabel(g, 'house')) + ':</b> ' + esc(t.house) + '</p>' : '')
      + '<h4>Good play</h4><p>' + esc(t.tip) + '</p><h4>Who plays it</h4><p>' + own.map(function (p) { return esc(up(p.people)) + ' (' + esc(p.name) + ')'; }).join(', ')
      + (also ? '. ' + also + ' other ' + (also === 1 ? 'people plays' : 'peoples play') + ' it too' : '') + '.</p>' + btn('sit', g.key, 'Play ' + esc(g.title), 'go') + '</div></details>';
  }

  // ---------------------------------------------------------------- playing
  function table() { return { key: null, form: 'tavern', bet: BETS[0], purse: START, pot: 0, round: null, won: 0, lost: 0, tied: 0, hint: false, note: '' }; }
  function forms(key) { return key === 'fine-print' ? ['tavern'] : D.GAMES[key].forms; }
  function sit(s, key, form) {
    if (s.round && !s.round.done) { s.note = 'Finish this round first. Your dice are already out.'; return false; }
    s.note = '';
    s.purse += s.pot / 2;                                  // a pot nobody won goes home when you leave it
    s.pot = 0; s.key = key; s.round = null; s.hint = false;
    s.form = form && forms(key).indexOf(form) !== -1 ? form : forms(key).indexOf(s.form) !== -1 ? s.form : forms(key)[0];
    return true;
  }
  function deal(s, rng) {
    if (!s.key || (s.round && !s.round.done) || s.purse < s.bet) return;
    s.purse -= s.bet; s.hint = false;
    s.round = D.begin(s.key, s.form, s.bet, { rng: rng, pot: s.pot, host: s.form === 'house' && s.key !== 'on-off' ? 'The house' : 'Your opponent' });
    s.pot = 0;
    ended(s);
  }
  function choose(s, code, rng) {
    if (!s.round || s.round.done) return;
    s.hint = false; s.note = '';
    D.play(s.round, code, rng);
    ended(s);
  }
  function ended(s) {
    var r = s.round;
    if (!r.done || r.counted) return;
    r.counted = true;
    s.purse += r.paid; s.pot = r.carry;
    if (r.result === 'win') s.won++; else if (r.result === 'lose') s.lost++; else s.tied++;
  }
  function verdict(r) {
    var net = r.paid - r.bet;
    if (r.result === 'stays') return ['Everyone is over', 'The pot of ' + coins(r.carry) + ' stays for the next round.', 'even'];
    if (r.result === 'signed') return ['You take the way out', coins(r.paid) + ' of your ' + r.bet + ' come back.', 'even'];
    if (r.result === 'tie') return [r.game === 'haggle' ? 'No sale' : 'A tie', net > 0 ? 'You share the pot and come out ' + coins(net) + ' ahead.' : 'Your bet comes back.', 'even'];
    if (r.result === 'win') return ['You win ' + coins(net), coins(r.paid) + ' come back to your purse.', 'win'];
    return ['You lose ' + coins(-net), r.paid ? coins(r.paid) + ' of your ' + r.bet + ' come back.' : 'The bet is gone.', 'lose'];
  }
  function dice(list, cls) { return '<div class="dg-dice">' + list.map(function (d) { return '<span class="dg-die ' + (d === '?' ? 'covered' : '') + ' ' + (cls || '') + '">' + esc(d) + '</span>'; }).join('') + '</div>'; }
  function boardHtml(r) {
    var g = D.GAMES[r.game], h = r.hand || {}, out = '';
    if (r.turn) {
      if (r.game === 'eat-moon') out += '<div class="dg-moon" role="img" aria-label="' + r.turn.left + ' of 14 left of the moon">' + Array.apply(null, Array(14)).map(function (_, i) { return '<i' + (i < r.turn.left ? '' : ' class="gone"') + '></i>'; }).join('') + '</div>';
      out += r.said.length ? '<ol class="dg-log">' + r.said.slice(-8).map(function (x) { return '<li' + (x[2] ? ' class="me"' : '') + '><b>' + esc(x[0]) + '</b> ' + md(x[1]) + '</li>'; }).join('') + '</ol>' : '';
      return out + (r.done ? '' : '<p class="dg-ask">' + (r.turn.ask ? 'Who bites first?' : md(g.turnShow(r.turn)) + ' Your turn.') + '</p>');
    }
    if (r.game === 'rope-bridge') out += dice(h.d.map(function (d) { return d || '·'; }), 'plank');
    else if (r.game === 'stone-bowl') out += dice(r.done ? r.other.shown.concat(r.other.hidden) : h.shown.concat(['?', '?', '?']));
    else if (r.game === 'long-shot' || r.game === 'on-off') out += '';
    else if (r.game === 'louder' && !r.done) out += dice(r.other.d);
    else if (h.d && h.d.length) out += dice(h.d);
    else if (r.done && r.other && r.other.d) out += dice(r.other.d);
    if (!r.done) {
      var mine = r.game === 'rope-bridge' || r.game === 'stone-bowl' ? '' : g.show(h, r.form), ask = g.prompt(h, r.form);
      if (r.game === 'louder') ask = 'The old toad croaks **' + h.beat + '**. Beat it, in one try.';
      return out + (mine ? '<p>You have ' + md(mine) + '.</p>' : '') + (ask ? '<p class="dg-ask">' + md(ask) + '</p>' : '');
    }
    return out + r.summary.map(function (x) { return '<p>' + (x[0] ? '<b>' + esc(x[0]) + ':</b> ' : '') + md(x[1]) + '</p>'; }).join('');
  }
  function choicesHtml(r, hint) {
    var list = D.choices(r), best = hint ? D.good(r) : null;
    if (!list.length) return '';
    var tell = hint ? '<p class="dg-hint">A good player would pick <b>' + esc((list.filter(function (c) { return c[0] === best; })[0] || ['', ''])[1]) + '</b>.</p>' : '';
    if (list.length > 12) {
      var label = r.game === 'haggle' ? 'Your bid' : 'Your guess', mid = list[Math.floor(list.length / 2)][0];
      return tell + '<div class="dg-pick"><label for="dg-number">' + label + '</label><select id="dg-number">' + list.map(function (c) {
        return '<option value="' + c[0] + '"' + (c[0] === (hint ? best : mid) ? ' selected' : '') + '>' + esc(c[1]) + '</option>';
      }).join('') + '</select>' + btn('number', '', r.game === 'haggle' ? 'Bid' : 'Guess', 'go') + '</div>';
    }
    return tell + '<div class="dg-choices' + (list.length > 6 && r.game !== 'on-off' ? ' many' : '') + '">' + list.map(function (c) { return btn('choose', c[0], esc(c[1]), hint && c[0] === best ? 'best' : ''); }).join('') + '</div>';
  }
  function playHtml(s) {
    if (!s.key) return '<p class="dg-none">Pick a game above or below, and press Play.</p>';
    var g = BY_KEY[s.key], r = s.round, open = r && !r.done, list = forms(s.key), broke = s.purse < BETS[0] && !open;
    var out = '<div class="dg-head"><div><h3 id="dg-title" tabindex="-1">' + esc(g.title) + '</h3><p class="dg-sub">' + esc(g.own) + '. ' + esc(up(g.dice)) + '.</p></div>'
      + '<dl class="dg-purse"><div><dt>Purse</dt><dd>' + s.purse.toLocaleString('en-US') + '</dd></div><div><dt>Won</dt><dd>' + s.won + '</dd></div><div><dt>Lost</dt><dd>' + s.lost + '</dd></div></dl></div>';
    if (list.length > 1) out += '<div class="dg-seg" role="group" aria-label="Where you play">' + list.map(function (f) {
      return btn('form', f, esc(formLabel(g, f)), '', ' aria-pressed="' + (f === s.form) + '"' + (open ? ' disabled' : '')); }).join('') + '</div>';
    if (open && s.note) out += '<p class="dg-hint" role="status">' + esc(s.note) + '</p>';
    if (open) out += '<div class="dg-board">' + boardHtml(r) + '</div>' + choicesHtml(r, s.hint) + '<p class="dg-foot">' + btn('hint', '', 'Show a good move', 'link') + '</p>';
    else {
      if (r) { var v = verdict(r); out += '<div class="dg-board">' + boardHtml(r) + '</div><div class="dg-result ' + v[2] + '"><strong>' + esc(v[0]) + '</strong><span>' + esc(v[1]) + '</span></div>'; }
      else out += '<div class="dg-board"><ul class="dg-rules">' + g.rules.concat(g[s.form] || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
      if (broke) out += '<p class="dg-ask">Your purse is empty.</p><div class="dg-deal">' + btn('fresh', '', 'Start again with ' + coins(START), 'go') + '</div>';
      else out += '<div class="dg-deal"><div class="dg-seg" role="group" aria-label="Your bet">' + BETS.map(function (b) {
        return btn('bet', b, String(b), '', ' aria-pressed="' + (b === s.bet) + '"' + (s.purse < b || s.pot ? ' disabled' : '') + ' aria-label="Bet ' + b + ' coins"'); }).join('') + '</div>'
        + btn('deal', '', (r ? 'Play again for ' : 'Play for ') + coins(s.bet), 'go') + '</div>';
      if (s.pot) out += '<p class="dg-sub">' + coins(s.pot) + ' wait in the bowl. If you leave for another game, your half comes back.</p>';
    }
    return out;
  }

  /* One press. Returns true when the table has to be drawn again. */
  function act(s, what, value, rng) {
    if (what === 'sit') return sit(s, value);
    if (what === 'form') return sit(s, s.key, value);
    if (what === 'bet') { if ((s.round && !s.round.done) || s.pot) return false; s.bet = Number(value); return true; }
    if (what === 'deal') { if (s.purse < s.bet) s.bet = BETS.filter(function (b) { return b <= s.purse; }).pop() || BETS[0]; deal(s, rng); return true; }
    if (what === 'choose') { choose(s, Number(value), rng); return true; }
    if (what === 'hint') { s.hint = true; return true; }
    if (what === 'fresh') { var key = s.key, form = s.form, clean = table(); Object.keys(clean).forEach(function (k) { s[k] = clean[k]; }); return sit(s, key, form); }
    return false;
  }

  function boot(doc) {
    var $ = function (id) { return doc.getElementById(id); }, s = table();
    $('dg-games').innerHTML = DATA.games.map(gameHtml).join('');
    $('dg-found').innerHTML = foundHtml('');
    $('dg-every').innerHTML = everyHtml('');
    function draw() { $('dg-play').innerHTML = playHtml(s); }
    function go(el) { if (el) el.scrollIntoView({ block: 'start' }); }
    function openGame(key) { var d = $(key); if (d && BY_KEY[key]) { d.open = true; go(d); } }
    sit(s, 'cairn');                                       // open on the closest-to-21 game, ready to play
    draw();
    $('dg-who').addEventListener('input', function () { $('dg-found').innerHTML = foundHtml(this.value); });
    doc.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b) return;
      var what = b.getAttribute('data-act'), v = b.getAttribute('data-v');
      if (what === 'open') { e.preventDefault(); openGame(v); if (root.history && root.history.replaceState) try { root.history.replaceState(null, '', '#' + v); } catch (x) { /* a framed page may refuse */ } return; }
      if (what === 'setting') {
        Array.prototype.forEach.call(doc.querySelectorAll('[data-act=setting]'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        $('dg-every').innerHTML = everyHtml(v); return;
      }
      if (what === 'number') { what = 'choose'; v = $('dg-number').value; }
      var ok = act(s, what, v);
      if (what === 'sit' && !ok) { draw(); go($('play')); return; }
      if (!ok) return;
      draw();
      if (what === 'sit') { go($('play')); $('dg-title').focus({ preventScroll: true }); }
      else if (what === 'deal' || what === 'choose' || what === 'hint') {
        var first = doc.querySelector('#dg-play .dg-choices button, #dg-number, #dg-play .dg-deal .go');
        if (first) first.focus({ preventScroll: true });
      }
    });
    function fromHash() { var k = decodeURIComponent((root.location && root.location.hash || '').slice(1)); if (BY_KEY[k]) openGame(k); }
    root.addEventListener('hashchange', fromHash);
    fromHash();
  }

  root.DiceGamesPage = { find: find, foundHtml: foundHtml, everyHtml: everyHtml, gameHtml: gameHtml, playHtml: playHtml, table: table, act: act, boot: boot, BETS: BETS, START: START };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.DiceGamesPage;
  if (typeof document !== 'undefined' && document.getElementById) boot(document);
})(typeof globalThis !== 'undefined' ? globalThis : this);
