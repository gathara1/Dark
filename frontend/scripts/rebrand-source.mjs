import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".");
const textExtensions = new Set([".html", ".ts", ".tsx", ".js", ".jsx", ".css", ".json", ".svg", ".txt", ".xml"]);
const replacements = [
  [/Inconnu Boy Sensei/gi, "Lycifer"],
  [/OBSYDIA\s*AI/gi, "Alurb AI"],
  [/\bOBSYDIA\b/gi, "Alurb"],
  [/obsydia · project builder/gi, "Alurb · project builder"],
  [/OBSYDIA_API_KEY/g, "ALURB_API_KEY"],
  [/\/obsydia-avatar\.png/g, "/alurb-mark.svg"],
  [/\/favicon\.png/g, "/alurb-mark.svg"],
  [/\/apple-touch-icon\.png/g, "/alurb-mark.svg"]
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
if (session.includes(marker) && !session.includes('c.app.name = "Alurb AI"')) {
  const normalized = session.replace(marker, `        c.app = { ...c.app, name: "Alurb AI", creator: "Lycifer", email: "michalmugo@gmail.com" };\n        c.ai = { ...c.ai, displayName: "Alurb", welcomeMessage: "Welcome to Alurb AI. What would you like to create today?", welcomeMessageFr: "Bienvenue sur Alurb AI. Que souhaitez-vous créer aujourd'hui ?" };\n${marker}`);
  await writeFile(sessionFile, normalized);
}
