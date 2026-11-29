// A ~60-line assert runner (no framework, no Node): test/index.html imports the *.test.mjs files, then run() prints pass/fail into
// the page and document.title ("PASS 42/42" / "FAIL 3 of 42").

const tests = [];

export function test(name, fn) {
  tests.push({name, fn});
}

export class AssertionError extends Error {}

export function assert(cond, msg = "assertion failed") {
  if (!cond) throw new AssertionError(msg);
}

export function eq(actual, expected, msg = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new AssertionError(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
}

export async function rejects(promise, msg = "expected a rejection") {
  try { await promise; } catch { return; }
  throw new AssertionError(msg);
}

export async function run(out = document.getElementById("results")) {
  let failed = 0;
  const lines = [];
  for (const {name, fn} of tests) {
    try {
      await fn();
      lines.push({ok: true, text: `PASS  ${name}`});
    } catch (err) {
      failed++;
      lines.push({ok: false, text: `FAIL  ${name}: ${err?.message ?? err}`});
      console.error(name, err);
    }
  }
  if (out) {
    out.innerHTML = "";
    for (const l of lines) {
      const li = document.createElement("li");
      li.className = l.ok ? "pass" : "fail";
      li.textContent = l.text;
      out.append(li);
    }
  }
  const summary = failed ? `FAIL ${failed} of ${tests.length}` : `PASS ${tests.length}/${tests.length}`;
  document.title = summary;
  const s = document.getElementById("summary");
  if (s) s.textContent = summary;
  return {failed, total: tests.length, lines};
}
