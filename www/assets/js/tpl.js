// tpl.js – Client für Vorlagen, die im Admin-Bereich verwaltet werden (templates.php).
// root: Pfad zum Anwendungsordner, z. B. '' im Editor oder '../' im Workflow.

import { allows } from './lesson.js';

export async function listTemplates(root, kind) {
  if (!allows('templates')) return [];
  const r = await fetch(`${root}templates.php?a=list&kind=${encodeURIComponent(kind)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('Die Vorlagen konnten nicht geladen werden.');
  const j = await r.json();
  return j.templates || [];
}

export async function fetchTemplateBytes(root, id) {
  if (!allows('templates')) throw new Error('Vorlagen sind in dieser Lektion gesperrt.');
  const r = await fetch(`${root}templates.php?a=get&id=${encodeURIComponent(id)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('Die Vorlage konnte nicht geladen werden.');
  return new Uint8Array(await r.arrayBuffer());
}

const FORMAT_LABEL = { vylarisdb: 'Datenbank', vylarisworkflow: 'Workflow-Projekt', vylariswf: 'Workflow-Projekt' };
const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

/** HTML-Raster der Vorlagen. builtin: [{key, name, description, icon}] werden vorangestellt. */
export function templateGridHTML(list, root, esc, builtin = []) {
  const card = (attrs, thumb, name, desc, meta) => `<button class="tpl-card" ${attrs}>
    <span class="tpl-thumb">${thumb}</span>
    <span class="tpl-body"><b>${esc(name)}</b>${desc ? `<small>${esc(desc)}</small>` : ''}<em>${esc(meta)}</em></span></button>`;
  const items = builtin.map((b) => card(`data-builtin="${esc(b.key)}"`, `<i class="bx ${b.icon || 'bx-book-open'}"></i>`, b.name, b.description, 'Mitgeliefertes Beispiel'))
    .concat(list.map((t) => card(`data-tpl="${esc(t.id)}"`, t.thumb ? `<img src="${esc(`${root}templates.php?a=thumb&id=${t.id}&v=${t.updated}`)}" alt="" loading="lazy">` : `<i class="bx ${t.format === 'vylarisdb' ? 'bx-data' : 'bx-git-merge'}"></i>`, t.name, t.description, `${FORMAT_LABEL[t.format] || 'Vorlage'} · ${size(t.size)}`)));
  return items.length ? `<div class="tpl-grid">${items.join('')}</div>` : '<p class="muted">Es sind noch keine Vorlagen vorhanden.</p>';
}
