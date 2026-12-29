// Finds every template in templates/<folder>/template.json.
// A template can "extend" another one and only list what it changes.
// An optional templates/<folder>/template.js can export hooks (see templates/README.md).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base?.[k]) ? merge(base[k], v) : v;
  return out;
}

export async function loadTemplates(dir) {
  const raw = new Map();
  if (!fs.existsSync(dir)) return new Map();
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const folder = path.join(dir, ent.name);
    const file = path.join(folder, 'template.json');
    if (!fs.existsSync(file)) continue;
    try {
      const t = JSON.parse(fs.readFileSync(file, 'utf8'));
      t.id = t.id || ent.name;
      t.folder = folder;
      raw.set(t.id, t);
    } catch (e) {
      console.warn(`Skipping template ${ent.name}: ${e.message}`);
    }
  }

  const resolved = new Map();
  const resolve = (id, seen = []) => {
    if (resolved.has(id)) return resolved.get(id);
    const t = raw.get(id);
    if (!t) return null;
    if (seen.includes(id)) throw new Error(`Templates extend each other in a loop: ${[...seen, id].join(' -> ')}`);
    let full = t;
    if (t.extends) {
      const parent = resolve(t.extends, [...seen, id]);
      if (!parent) { console.warn(`Template ${id} extends ${t.extends}, which was not found.`); return null; }
      full = merge(parent, t);
      full.folder = t.folder;
      full.parentFolder = parent.folder;
      full.hooksFile = parent.hooksFile;
    }
    const hooks = path.join(t.folder, 'template.js');
    if (fs.existsSync(hooks)) full.hooksFile = hooks;
    resolved.set(id, full);
    return full;
  };
  for (const id of raw.keys()) {
    try { resolve(id); } catch (e) { console.warn(e.message); }
  }

  for (const t of resolved.values()) {
    t.hooks = {};
    if (t.hooksFile) {
      try {
        const v = fs.statSync(t.hooksFile).mtimeMs;
        t.hooks = await import(`${pathToFileURL(t.hooksFile).href}?v=${v}`);
      } catch (e) {
        console.warn(`Template ${t.id}: template.js failed to load: ${e.message}`);
      }
    }
  }
  return resolved;
}

// What the web page needs to know about a template.
export function publicTemplate(t) {
  const { folder, parentFolder, hooksFile, hooks, ...rest } = t;
  return { ...rest, custom: !!t.extends };
}

export function settingsFor(template, saved) {
  return { ...(template?.defaults || {}), ...(saved || {}) };
}

// Save a project's current settings as a new template that extends the one it uses.
export function saveAsTemplate(dir, baseTemplate, { name, description }, settings) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'my-template';
  let id = slug, n = 2;
  while (fs.existsSync(path.join(dir, id))) id = `${slug}-${n++}`;
  fs.mkdirSync(path.join(dir, id), { recursive: true });
  const changed = {};
  for (const [k, v] of Object.entries(settings || {})) if (baseTemplate.defaults?.[k] !== v) changed[k] = v;
  const t = {
    id, name, version: '1.0.0',
    description: description || `Based on ${baseTemplate.name}, with your own settings.`,
    extends: baseTemplate.id,
    defaults: changed,
  };
  fs.writeFileSync(path.join(dir, id, 'template.json'), JSON.stringify(t, null, 2));
  return id;
}
