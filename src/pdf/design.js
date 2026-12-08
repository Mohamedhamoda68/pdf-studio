import { uid } from '../core/util.js';

export const MM = 72 / 25.4;
export const PAGE_SIZES = {
  A0: [841 * MM, 1189 * MM], A1: [594 * MM, 841 * MM], A2: [420 * MM, 594 * MM],
  A3: [297 * MM, 420 * MM], A4: [210 * MM, 297 * MM], A5: [148 * MM, 210 * MM], A6: [105 * MM, 148 * MM],
  Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224],
};
export const SIZE_NAMES = Object.keys(PAGE_SIZES);

export function pageSize(name, orientation = 'portrait') {
  const [w, h] = PAGE_SIZES[name] || PAGE_SIZES.A4;
  return orientation === 'landscape' ? { width: h, height: w } : { width: w, height: h };
}

export function createProject({ name = 'مستند جديد', size = 'A4', orientation = 'portrait', margin = 14 } = {}) {
  const { width, height } = pageSize(size, orientation);
  return {
    id: uid('prj'),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    doc: { size, orientation, width, height, margin: margin * MM, dpi: 200, background: '#ffffff' },
    pages: [createPage({ width, height, margin: margin * MM })],
  };
}

export function createPage({ width, height, margin, templateId = 'blank' } = {}) {
  return {
    id: uid('pg'),
    width, height,
    margin: { t: margin, r: margin, b: margin, l: margin },
    background: { type: 'color', color: '#ffffff' },
    template: { id: templateId, color: '#c9d2e3', opts: {} },
    elements: [],
  };
}

export const elements = {
  text(over = {}) {
    return {
      id: uid('el'), type: 'text', x: 60, y: 80, w: 300, h: 40, rotation: 0, opacity: 1, locked: false,
      text: 'نص جديد', fontFamily: 'Cairo', fontSize: 20, fontWeight: '400', fill: '#151922',
      align: 'right', dir: 'rtl', lineHeight: 1.35, ...over,
    };
  },
  image(over = {}) {
    return { id: uid('el'), type: 'image', x: 80, y: 120, w: 240, h: 180, rotation: 0, opacity: 1, locked: false, src: '', ...over };
  },
  rect(over = {}) {
    return { id: uid('el'), type: 'rect', x: 80, y: 120, w: 200, h: 120, rotation: 0, opacity: 1, locked: false, fill: 'transparent', stroke: '#2f62ff', strokeWidth: 2, radius: 6, ...over };
  },
  ellipse(over = {}) {
    return { id: uid('el'), type: 'ellipse', x: 90, y: 140, w: 160, h: 120, rotation: 0, opacity: 1, locked: false, fill: 'transparent', stroke: '#2f62ff', strokeWidth: 2, ...over };
  },
  line(over = {}) {
    return { id: uid('el'), type: 'line', x: 80, y: 160, w: 200, h: 2, rotation: 0, opacity: 1, locked: false, stroke: '#151922', strokeWidth: 2, ...over };
  },
  table(over = {}) {
    return { id: uid('el'), type: 'table', x: 70, y: 160, w: 340, h: 180, rotation: 0, opacity: 1, locked: false, rows: 4, cols: 3, stroke: '#9aa7bd', strokeWidth: 1, headerFill: '#eef2f9', ...over };
  },
};

export function addPage(project, afterIndex = null, templateId = 'blank') {
  const { width, height } = project.doc;
  const p = createPage({ width, height, margin: project.doc.margin, templateId });
  const at = afterIndex === null ? project.pages.length : afterIndex + 1;
  project.pages.splice(at, 0, p);
  return p;
}

export function serialize(project) { return JSON.parse(JSON.stringify(project)); }
