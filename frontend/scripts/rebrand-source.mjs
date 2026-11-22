import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".");
const textExtensions = new Set([".html", ".ts", ".tsx", ".js", ".jsx", ".css", ".json", ".svg", ".txt", ".xml"]);
const logoUrl = "https://files.catbox.moe/rgvxwj.png";
const replacements = [
  [/Inconnu Boy Sensei/gi, "Gathara"],
  [/\bLycifer\b/gi, "Gathara"],
  [/OBSYDIA\s*AI/gi, "Alurb AI"],
  [/\bOBSYDIA\b/gi, "Alurb"],
  [/obsydia · project builder/gi, "Alurb · project builder"],
  [/OBSYDIA_API_KEY/g, "ALURB_API_KEY"],
  [/\/obsydia-avatar\.png/g, logoUrl],
  [/\/obsydia-hero\.jpg/g, logoUrl],
  [/\/favicon\.png/g, logoUrl],
  [/\/apple-touch-icon\.png/g, logoUrl],
  [/\/icon-192\.png/g, logoUrl]
];

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") await walk(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    const original = await readFile(file, "utf8");
    const branded = replacements.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), original);
    if (branded !== original) await writeFile(file, branded);
  }
}

await walk(root);

const sessionFile = path.join(root, "src/lib/session.tsx");
const session = await readFile(sessionFile, "utf8");
const marker = "        setConfig(c);";
if (session.includes(marker) && !session.includes('creator: "Gathara"')) {
  const normalized = session.replace(marker, `        c.app = { ...c.app, creator: "Gathara" };\n${marker}`);
  await writeFile(sessionFile, normalized);
}
