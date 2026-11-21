import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const output = path.resolve("dist");
const textExtensions = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".xml"]);
const replacements = [
  [/Inconnu Boy Sensei/gi, "Lycifer"],
  [/OBSYDIA\s*AI/gi, "Alurb AI"],
  [/\bOBSYDIA\b/gi, "Alurb"],
  [/OBSYDIA_API_KEY/g, "ALURB_API_KEY"]
];

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    const original = await readFile(file, "utf8");
    const branded = replacements.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), original);
    if (branded !== original) await writeFile(file, branded);
  }
}

await walk(output);
