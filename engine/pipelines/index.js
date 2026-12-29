// Loads every pipeline in engine/pipelines/<folder>/index.js. Drop a new folder in to add one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REQUIRED = ['id', 'analyze', 'autoPick', 'plan', 'render'];

export async function loadPipelines() {
  const map = new Map();
  for (const ent of fs.readdirSync(here, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = path.join(here, ent.name, 'index.js');
    if (!fs.existsSync(file)) continue;
    try {
      const mod = await import(pathToFileURL(file).href);
      const missing = REQUIRED.filter((k) => !(k in mod));
      if (missing.length) { console.warn(`Pipeline ${ent.name} is missing: ${missing.join(', ')}`); continue; }
      map.set(mod.id, mod);
    } catch (e) {
      console.warn(`Pipeline ${ent.name} failed to load: ${e.message}`);
    }
  }
  return map;
}
