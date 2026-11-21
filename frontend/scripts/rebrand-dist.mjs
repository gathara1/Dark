import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const output = path.resolve("dist");
const textExtensions = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".xml"]);

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;

    const original = await readFile(file, "utf8");
    const branded = original
      .replace(/Inconnu Boy Sensei/gi, "Lycifer")
      .replace(/OBSYDIA\s*AI/gi, "Alurb AI")
      .replace(/\bOBSYDIA\b/gi, "Alurb");
    if (branded !== original) await writeFile(file, branded);
  }
}

await walk(output);
