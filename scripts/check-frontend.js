const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("app.js", "utf8");

// Catch duplicate IDs early: they make menus, dialogs and notices target
// the wrong element in browsers, especially after UI changes.
const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const seen = new Set();
const duplicates = new Set();
for (const id of ids) {
  if (seen.has(id)) duplicates.add(id);
  seen.add(id);
}
if (duplicates.size) {
  throw new Error("Duplicate index.html IDs: " + [...duplicates].join(", "));
}

// Check literal app.js element lookups against the page. These two nodes
// are intentionally created dynamically by loadChats().
const dynamicIds = new Set(["chatSearch", "exportAllChats"]);
const lookups = new Set([...app.matchAll(/\$\(["']([^"']+)["']\)/g)].map((match) => match[1]));
const missing = [...lookups].filter((id) => !seen.has(id) && !dynamicIds.has(id));
if (missing.length) {
  throw new Error("app.js references missing HTML IDs: " + missing.join(", "));
}

// Parse inline JavaScript in index.html as well as the external app.js check.
const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
let checked = 0;
for (let index = 0; index < blocks.length; index += 1) {
  const [, attributes, source] = blocks[index];
  if (/\bsrc\s*=/.test(attributes) || !source.trim()) continue;
  const type = (attributes.match(/\btype=["']([^"']+)["']/i) || [])[1] || "text/javascript";
  if (!/(java|ecma)script/i.test(type) && type !== "module") continue;
  new vm.Script(source, { filename: "index.html:inline-" + (index + 1) });
  checked += 1;
}
if (!checked) throw new Error("No inline index.html scripts were checked.");
console.log("Frontend integrity OK: " + ids.length + " unique IDs, " + lookups.size + " app lookups, " + checked + " inline scripts.");
