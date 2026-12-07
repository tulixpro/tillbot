const fs = require("node:fs");
const vm = require("node:vm");

const files = ["index.html", "core-demo.html", "updates.html"];
let checked = 0;

for (const file of files) {
  const html = fs.readFileSync(file, "utf8");
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];

  for (let index = 0; index < blocks.length; index += 1) {
    const [, attributes, source] = blocks[index];
    if (/\bsrc\s*=/.test(attributes) || !source.trim()) continue;
    const type = attributes.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1]?.toLowerCase();
    if (type && !["text/javascript", "application/javascript", "module"].includes(type)) continue;
    new vm.Script(source, { filename: file + ":inline-" + (index + 1) });
    checked += 1;
  }
}

if (!checked) throw new Error("No frontend inline scripts were checked.");
console.log("Frontend inline JavaScript syntax OK (" + checked + " scripts).");
