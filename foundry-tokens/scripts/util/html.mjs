// HTML escaping for the module's own markup.

const ESC = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ESC[c]);
}
