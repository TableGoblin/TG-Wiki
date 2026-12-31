/* D-speech -- Play button for the translator page: reads a translation aloud with the browser's own voices (Web Speech API).
   Each language uses the real-language voice that sounds closest, with a backup, and each word is respelled for that voice first.
   The data is copied from lexicon/languages/<language>/speech.json on the language branch (tools/translator_speech_bundle.py).
   Nothing is sent to Table Goblin. On-device voices come first; online voices (which send the text to their provider) are a backup, then English. */
(function () {
  "use strict";
  var SPEECH = {"tg-w-959231":{"voices":["es-MX","es-ES"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-977948":{"voices":["en-GB","en-US"],"rules":[["hr","hrr"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-606211":{"voices":["en-GB","en-US"],"rules":[["uu","oo"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-503481":{"voices":["pt-BR","fr-FR"],"rules":[["zh","j"],["sh","ch"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-470595":{"voices":["cs-CZ","pl-PL"],"rules":[["sh","š"],["zh","ž"],["kh","ch"],["x","ch"],["th","t"],["q","k"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-366452":{"voices":["de-DE","sv-SE","nl-NL"],"rules":[["kh","ch"],["th","t"],["w","w"],["v","w"],["y","j"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-452834":{"voices":["es-ES","it-IT"],"rules":[["th","z"],["ae","ai"],["w","u"],["y","i"],["v","v"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-662665":{"voices":["de-DE","nl-NL"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-949368":{"voices":["hu-HU","cs-CZ"],"rules":[["ch","cs"],["j","dzs"],["s","sz"],["a","á"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-965322":{"voices":["en-US","en-GB"],"rules":[["u","oo"],["a","ah"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-553226":{"voices":["it-IT","es-ES"],"rules":[["ke","che"],["ki","chi"],["ge","ghe"],["gi","ghi"],["k","c"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-845605":{"voices":["nl-NL","de-DE"],"rules":[["q","k"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-115012":{"voices":["nb-NO","sv-SE","da-DK"],"rules":[["o","å"],["u","o"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-517780":{"voices":["ar-SA","ar-EG","ar"],"rules":[["aa","ا"],["ii","ي"],["uu","و"],["kh","خ"],["th","ث"],["sh","ش"],["q","ق"],["h","ه"],["s","س"],["r","ر"],["l","ل"],["m","م"],["n","ن"],["d","د"],["t","ت"],["b","ب"],["f","ف"],["y","ي"],["a","َ"],["i","ِ"],["u","ُ"],["e","ِ"]],"word_start":[["a","أَ"],["i","إِ"],["u","أُ"],["e","إِ"]],"backup":{"voices":["tr-TR"],"rules":[["kh","h"],["q","k"],["aa","â"],["ii","î"],["uu","û"],["sh","ş"],["th","t"]]},"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-965739":{"voices":["nl-NL","de-DE"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-165563":{"voices":["it-IT","es-ES"],"rules":[["ky","chi"],["ny","gn"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-355307":{"voices":["it-IT","es-ES"],"rules":[["aa","a"],["ii","i"],["sh","sci"],["z","s"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-906102":{"voices":["nl-NL","de-DE"],"rules":[["gh","g"],["uu","oe"],["sh","sj"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-705735":{"voices":["es-ES","it-IT"],"rules":[["ss","s"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-803625":{"voices":["pl-PL","cs-CZ"],"rules":[["sh","sz"],["ts","c"],["hm","hm "],["hn","hn "]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-860155":{"voices":["en-GB","en-US"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-707712":{"voices":["id-ID","it-IT"],"rules":[["th","t"],["ae","ai"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-240196":{"voices":["it-IT","es-ES"],"rules":[["sh","sci"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-339769":{"voices":["pt-PT","it-IT"],"rules":[["w","u"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-964516":{"voices":["nl-NL","de-DE"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-484789":{"voices":["it-IT","es-ES"],"rules":[["bh","b"],["dh","d"],["aa","a"],["oo","u"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-445946":{"voices":["it-IT","es-ES"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-722614":{"voices":["pl-PL","cs-CZ"],"rules":[["kv","kw"],["gv","gw"],["tv","tw"],["dv","dw"],["v","w"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-864025":{"voices":["id-ID","ms-MY"],"rules":[],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}},"tg-w-286369":{"voices":["it-IT","es-ES"],"rules":[["ee","i"]],"fallback":{"voices":["en-US","en-GB","en"],"text":"english_respelling"}}};
  var voices = [];
  function loadVoices() { try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; } }
  function supported() { return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window; }
  // find(codes, online): the first voice for one of the codes, on-device voices only, or online (network) voices only.
  function find(codes, online) {
    var i, j, want, v, lang;
    for (i = 0; i < codes.length; i++) {
      want = codes[i].toLowerCase();
      for (j = 0; j < voices.length; j++) {
        v = voices[j];
        if ((v.localService === false) !== online) continue;
        lang = String(v.lang || "").toLowerCase().replace("_", "-");
        if (lang === want || lang.indexOf(want.split("-")[0] + "-") === 0 || lang === want.split("-")[0]) return v;
      }
    }
    return null;
  }
  function respellWord(word, rules, starts) {
    var ordered = rules.slice().sort(function (a, b) { return b[0].length - a[0].length; });
    var first = (starts || []).slice().sort(function (a, b) { return b[0].length - a[0].length; });
    var w = word.toLowerCase(), out = "", i = 0, k, table, hit;
    while (i < w.length) {
      table = i === 0 ? first.concat(ordered) : ordered;
      hit = false;
      for (k = 0; k < table.length; k++) {
        if (w.substr(i, table[k][0].length) === table[k][0]) { out += table[k][1]; i += table[k][0].length; hit = true; break; }
      }
      if (!hit) { out += w.charAt(i); i += 1; }
    }
    return out;
  }
  function respell(text, rules, starts) {
    return String(text).replace(/-/g, "").replace(/\[\?\]/g, " ").replace(/[A-Za-z\u00C0-\u024F]+/g, function (m) { return respellWord(m, rules, starts); });
  }
  // plan(language): the best voice on this device. Order (owner 2026-12-24: online voices are fine as a backup):
  // on-device primary, on-device backup, online primary, online backup, then English (on-device, then online) reading the
  // pronunciation line.
  function plan(language, translation, pronunciation) {
    var s = SPEECH[language];
    if (!s) return null;
    var english = s.fallback ? s.fallback.voices : ["en-US", "en"];
    var steps = [];
    [false, true].forEach(function (online) {
      steps.push({codes: s.voices, online: online, kind: "primary", text: function () { return respell(translation, s.rules, s.word_start); }});
      if (s.backup) steps.push({codes: s.backup.voices, online: online, kind: "backup", text: function () { return respell(translation, s.backup.rules); }});
    });
    [false, true].forEach(function (online) {
      steps.push({codes: english, online: online, kind: "english", text: function () { return String(pronunciation || translation).replace(/\[\?\]/g, " "); }});
    });
    for (var i = 0; i < steps.length; i++) {
      var v = find(steps[i].codes, steps[i].online);
      if (v) return {voice: v, text: steps[i].text(), kind: steps[i].kind, online: steps[i].online};
    }
    return null;
  }
  function speak(language, translation, pronunciation, onNote) {
    if (!supported()) { if (onNote) onNote("This browser can't read text aloud."); return; }
    loadVoices();
    var p = plan(language, translation, pronunciation);
    if (!p) { if (onNote) onNote("No voice is installed on this device."); return; }
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(p.text);
    u.voice = p.voice; u.lang = p.voice.lang; u.rate = 0.85;
    window.speechSynthesis.speak(u);
    var msg = p.kind === "english" ? "Using an English voice, since this device has no closer one." : "";
    if (p.online) msg = (msg ? msg + " " : "") + "This voice runs online, so the line is sent to the voice provider to be read.";
    if (onNote) onNote(msg);
  }
  if (supported()) {
    loadVoices();
    try { window.speechSynthesis.addEventListener("voiceschanged", loadVoices); } catch (e) { window.speechSynthesis.onvoiceschanged = loadVoices; }
  }
  window.tgSpeech = {speak: speak, supported: supported, respell: respell, data: SPEECH, plan: plan};
})();
