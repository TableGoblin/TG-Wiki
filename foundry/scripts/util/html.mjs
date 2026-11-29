// HTML helpers: escaping for our own markup, and a sanitizer for the site's rules HTML before it goes into the page.

const ESC = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ESC[c]);
}

const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "BASE", "FORM", "INPUT", "BUTTON", "TEXTAREA",
  "SELECT", "SVG", "MATH", "TEMPLATE", "FRAME", "FRAMESET"]);
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction", "srcset", "poster"]);

/**
 * Strip anything active from rules HTML: script-like elements, inline handlers (on*), style attributes and non-http(s) / non-anchor
 * links. The dataset is our own static data, but the module never trusts markup it fetched. Needs a DOMParser (every browser).
 * Links that leave the page open in a new tab.
 */
export function sanitizeHTML(html, {DOMParserImpl = globalThis.DOMParser} = {}) {
  const doc = new DOMParserImpl().parseFromString(`<body>${html ?? ""}</body>`, "text/html");
  const walk = node => {
    for (const el of [...node.children]) {
      if (DROP.has(el.tagName.toUpperCase())) { el.remove(); continue; }
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || name === "style") { el.removeAttribute(attr.name); continue; }
        if (URL_ATTRS.has(name)) {
          const v = attr.value.trim();
          const ok = /^(https?:)?\/\//i.test(v) || /^#/.test(v) || /^https?:/i.test(v);
          if (!ok || name === "srcset") el.removeAttribute(attr.name);
        }
      }
      if (el.tagName === "A" && el.getAttribute("href") && !el.getAttribute("href").startsWith("#")) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      }
      walk(el);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

const ENTITIES = {amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'",
  lsquo: "'", ldquo: '"', rdquo: '"', times: "x", minus: "-"};

/** Plain lowercase text of an HTML fragment, for search (no DOM needed). */
export function plainText(html) {
  return String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
      if (ENTITIES[e.toLowerCase()] !== undefined) return ENTITIES[e.toLowerCase()];
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : " ";
      }
      return " ";
    })
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
