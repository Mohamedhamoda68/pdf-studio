/* Page templates drawn with the Canvas 2D API (used live by Konva and at export). */
const MM = 72 / 25.4;

function line(ctx, x1, y1, x2, y2, color, w = 1, dash = null) {
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color; ctx.lineWidth = w;
  if (dash) ctx.setLineDash(dash);
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.restore();
}
function rect(ctx, x, y, w, h, color, lw = 1) {
  ctx.save(); ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h); ctx.restore();
}
function dot(ctx, x, y, r, color) {
  ctx.save(); ctx.beginPath(); ctx.fillStyle = color; ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
function text(ctx, str, x, y, { size = 12, color = '#333', align = 'start', dir = 'rtl', weight = '400', family = 'Cairo' } = {}) {
  ctx.save();
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.direction = dir;
  ctx.font = `${weight} ${size}px ${family}, sans-serif`;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export const TEMPLATES = {
  blank: { name: 'ورق فارغ', group: 'blank', draw() {} },

  lined: {
    name: 'ورق مسطر', group: 'lined',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const gap = (opts.gap || 8) * MM;
      for (let y = m.t + gap; y < H - m.b; y += gap) line(ctx, m.l, y, W - m.r, y, color, 0.7);
      if (opts.marginLine !== false) line(ctx, W - m.r - (opts.marginOffset ?? 18) * MM, m.t, W - m.r - (opts.marginOffset ?? 18) * MM, H - m.b, color, 1.1);
    },
  },
  grid: {
    name: 'ورق مربعات', group: 'grid',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const gap = (opts.gap || 5) * MM;
      for (let x = m.l; x <= W - m.r; x += gap) line(ctx, x, m.t, x, H - m.b, color, 0.5);
      for (let y = m.t; y <= H - m.b; y += gap) line(ctx, m.l, y, W - m.r, y, color, 0.5);
    },
  },
  isometric: {
    name: 'شبكة أيزومترية', group: 'grid',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const gap = (opts.gap || 5) * MM;
      const h = gap * Math.sqrt(3) / 2;
      for (let y = m.t, row = 0; y <= H - m.b; y += h, row++) {
        line(ctx, m.l, y, W - m.r, y, color, 0.5);
      }
      for (let x = m.l - W; x <= W; x += gap * 1.5) {
        line(ctx, x, m.t, x + (H - m.t) * 0.577, H, color, 0.45);
        line(ctx, x, m.t, x - (H - m.t) * 0.577, H, color, 0.45);
      }
    },
  },
  dotted: {
    name: 'ورق منقط', group: 'dotted',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const gap = (opts.gap || 5) * MM;
      const r = opts.radius || 0.55;
      for (let y = m.t; y <= H - m.b; y += gap) for (let x = m.l; x <= W - m.r; x += gap) dot(ctx, x, y, r, color);
    },
  },
  cornell: {
    name: 'كورنيل للملاحظات', group: 'edu',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const cueW = (opts.cue || 45) * MM;
      const gap = (opts.gap || 8) * MM;
      for (let y = m.t + gap; y < H - m.b; y += gap) line(ctx, m.l, y, W - m.r, y, color, 0.55);
      line(ctx, W - m.r - cueW, m.t, W - m.r - cueW, H - m.b - 35 * MM, color, 1.2);
      line(ctx, m.l, H - m.b - 35 * MM, W - m.r, H - m.b - 35 * MM, color, 1.2);
      text(ctx, 'ملاحظات', W - m.r - 6, m.t + 16, { size: 13, color, align: 'right' });
      text(ctx, 'أفكار / أسئلة', W - m.r - cueW - 6, m.t + 16, { size: 13, color, align: 'right' });
      text(ctx, 'الخلاصة', W - m.r - 6, H - m.b - 22 * MM, { size: 13, color, align: 'right' });
    },
  },
  weekly: {
    name: 'مخطط أسبوعي', group: 'plan',
    draw(ctx, { W, H, m, color, opts = {} }) {
      const days = opts.days || ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
      const top = m.t + 26;
      const colW = (W - m.l - m.r) / days.length;
      rect(ctx, m.l, m.t, W - m.l - m.r, H - m.t - m.b, color, 1.2);
      line(ctx, m.l, top, W - m.r, top, color, 1.2);
      days.forEach((d, i) => {
        const x = W - m.r - colW * (i + 1);
        if (i > 0) line(ctx, x, m.t, x, H - m.b, color, 0.9);
        text(ctx, d, x + colW / 2, m.t + 18, { size: 12.5, color, align: 'center' });
      });
      const rowGap = (H - top - m.b) / 8;
      for (let i = 1; i < 8; i++) line(ctx, m.l, top + rowGap * i, W - m.r, top + rowGap * i, color, 0.45);
    },
  },
  daily: {
    name: 'مخطط يومي', group: 'plan',
    draw(ctx, { W, H, m, color }) {
      rect(ctx, m.l, m.t, W - m.l - m.r, H - m.t - m.b, color, 1.2);
      line(ctx, m.l, m.t + 30, W - m.r, m.t + 30, color, 1.1);
      text(ctx, 'التاريخ:  ____ / ____ / ________', W - m.r - 10, m.t + 21, { size: 12, color });
      const half = (W - m.l - m.r) / 2;
      const xm = W - m.r - half;
      line(ctx, xm, m.t + 30, xm, H - m.b, color, 1);
      const rows = 12;
      const g = (H - m.t - m.b - 30) / rows;
      for (let i = 1; i < rows; i++) line(ctx, m.l, m.t + 30 + g * i, W - m.r, m.t + 30 + g * i, color, 0.45);
      text(ctx, 'المهام', W - m.r - 8, m.t + 46, { size: 12, color });
      text(ctx, 'المواعيد', xm - 8, m.t + 46, { size: 12, color });
    },
  },
  todo: {
    name: 'قائمة مهام', group: 'plan',
    draw(ctx, { W, H, m, color, opts = {} }) {
      text(ctx, opts.title || 'قائمة المهام', W - m.r, m.t + 20, { size: 18, weight: '700', color });
      const start = m.t + 40;
      const gap = 11 * MM;
      const n = Math.floor((H - m.b - start) / gap);
      for (let i = 0; i < n; i++) {
        const y = start + i * gap;
        rect(ctx, W - m.r - 5 * MM, y - 4 * MM, 4 * MM, 4 * MM, color, 0.9);
        line(ctx, m.l, y + 2, W - m.r - 7 * MM, y + 2, color, 0.45);
      }
    },
  },
  exam: {
    name: 'ورقة اختبار', group: 'edu',
    draw(ctx, { W, H, m, color, opts = {} }) {
      text(ctx, opts.school || 'اسم المدرسة', W - m.r, m.t + 16, { size: 13, color });
      text(ctx, opts.title || 'ورقة اختبار', W / 2, m.t + 42, { size: 18, weight: '700', color, align: 'center' });
      line(ctx, m.l, m.t + 54, W - m.r, m.t + 54, color, 1.2);
      text(ctx, 'الاسم: ______________________', W - m.r, m.t + 74, { size: 12, color });
      text(ctx, 'الصف: ____________', W / 2, m.t + 74, { size: 12, color });
      text(ctx, 'الدرجة: ______', m.l + 70, m.t + 74, { size: 12, color });
      let y = m.t + 96;
      const gap = 9 * MM;
      for (let i = 1; i <= 12 && y < H - m.b - 10; i++) {
        text(ctx, `${i}) `, W - m.r, y, { size: 12, color });
        line(ctx, m.l, y + 3, W - m.r - 18, y + 3, color, 0.45);
        y += gap;
      }
    },
  },
  answersheet: {
    name: 'ورقة إجابات', group: 'edu',
    draw(ctx, { W, H, m, color }) {
      text(ctx, 'ورقة إجابات', W - m.r, m.t + 20, { size: 18, weight: '700', color });
      const cols = 2, per = 20;
      const colW = (W - m.l - m.r) / cols;
      for (let c = 0; c < cols; c++) {
        for (let i = 0; i < per; i++) {
          const x = W - m.r - colW * c - 10;
          const y = m.t + 50 + i * 9 * MM;
          if (y > H - m.b) break;
          text(ctx, `${c * per + i + 1})`, x, y, { size: 11.5, color });
          for (let k = 0; k < 4; k++) rect(ctx, x - 26 - k * 15, y - 8, 11, 11, color, 0.8);
        }
      }
    },
  },
  habit: {
    name: 'متتبع عادات', group: 'plan',
    draw(ctx, { W, H, m, color }) {
      text(ctx, 'متتبع العادات', W - m.r, m.t + 20, { size: 17, weight: '700', color });
      const cols = 8;
      const top = m.t + 36;
      const cw = (W - m.l - m.r) / cols;
      const rows = 12;
      const rh = Math.min(13 * MM, (H - m.b - top) / rows);
      for (let r = 0; r <= rows; r++) line(ctx, m.l, top + rh * r, W - m.r, top + rh * r, color, 0.5);
      for (let c = 0; c <= cols; c++) line(ctx, W - m.r - cw * c, top, W - m.r - cw * c, top + rh * rows, color, 0.5);
      const days = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'];
      days.forEach((d, i) => text(ctx, d, W - m.r - cw * (i + 1) - cw / 2, top + 12, { size: 10, color, align: 'center' }));
    },
  },
  calendar: {
    name: 'تقويم شهري', group: 'plan',
    draw(ctx, { W, H, m, color }) {
      text(ctx, 'الشهر: ____________', W - m.r, m.t + 18, { size: 14, weight: '600', color });
      const top = m.t + 32;
      const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
      const cw = (W - m.l - m.r) / 7;
      const rh = (H - m.b - top) / 6;
      rect(ctx, m.l, top, W - m.l - m.r, H - m.b - top, color, 1.1);
      days.forEach((d, i) => text(ctx, d, W - m.r - cw * i - cw / 2, top + 15, { size: 10.5, color, align: 'center' }));
      for (let r = 0; r <= 6; r++) line(ctx, m.l, top + 22 + (rh - 22 / 6) * r, W - m.r, top + 22 + (rh - 22 / 6) * r, color, 0.55);
      for (let c = 0; c <= 7; c++) line(ctx, W - m.r - cw * c, top + 22, W - m.r - cw * c, H - m.b, color, 0.55);
    },
  },
  music: {
    name: 'ورق موسيقى', group: 'special',
    draw(ctx, { W, H, m, color }) {
      const staffGap = 7;
      const groupH = staffGap * 4;
      let y = m.t + 30;
      while (y + groupH < H - m.b) {
        for (let i = 0; i < 5; i++) line(ctx, m.l, y + i * staffGap, W - m.r, y + i * staffGap, color, 0.7);
        y += groupH + 34;
      }
    },
  },
  handwriting: {
    name: 'تدريب خط', group: 'edu',
    draw(ctx, { W, H, m, color }) {
      const gap = 14 * MM;
      for (let y = m.t + gap; y < H - m.b; y += gap) {
        line(ctx, m.l, y, W - m.r, y, color, 0.9);
        line(ctx, m.l, y - gap / 2, W - m.r, y - gap / 2, color, 0.45, [3, 3]);
        line(ctx, m.l, y - gap / 4, W - m.r, y - gap / 4, color, 0.3, [2, 4]);
      }
    },
  },
  meeting: {
    name: 'محضر اجتماع', group: 'special',
    draw(ctx, { W, H, m, color }) {
      text(ctx, 'محضر اجتماع', W - m.r, m.t + 20, { size: 18, weight: '700', color });
      let y = m.t + 40;
      const rows = ['التاريخ', 'الوقت', 'المكان', 'الحضور', 'الموضوع'];
      for (const r of rows) {
        text(ctx, r + ':', W - m.r, y, { size: 11.5, color });
        line(ctx, m.l, y + 3, W - m.r - 70, y + 3, color, 0.5);
        y += 12 * MM;
      }
      text(ctx, 'المناقشات', W - m.r, y + 6, { size: 12, weight: '600', color });
      y += 18;
      const gap = 9 * MM;
      for (; y < H - m.b - 70; y += gap) line(ctx, m.l, y, W - m.r, y, color, 0.4);
      text(ctx, 'القرارات', W - m.r, H - m.b - 50, { size: 12, weight: '600', color });
      for (let yy = H - m.b - 40; yy < H - m.b; yy += gap) line(ctx, m.l, yy, W - m.r, yy, color, 0.4);
    },
  },
  recipe: {
    name: 'بطاقة وصفة', group: 'special',
    draw(ctx, { W, H, m, color }) {
      rect(ctx, m.l, m.t, W - m.l - m.r, H - m.t - m.b, color, 1.2);
      line(ctx, m.l, m.t + 40, W - m.r, m.t + 40, color, 1);
      text(ctx, 'اسم الوصفة', W - m.r - 10, m.t + 26, { size: 16, weight: '700', color });
      const half = (W - m.l - m.r) / 2;
      line(ctx, W - m.r - half, m.t + 40, W - m.r - half, H - m.b, color, 1);
      text(ctx, 'المكوّنات', W - m.r - 8, m.t + 60, { size: 12, weight: '600', color });
      text(ctx, 'الخطوات', W - m.r - half - 8, m.t + 60, { size: 12, weight: '600', color });
      for (let y = m.t + 76; y < H - m.b - 10; y += 9 * MM) {
        line(ctx, m.l, y, W - m.r - half - 6, y, color, 0.4);
        line(ctx, W - m.r - half + 6, y, W - m.r, y, color, 0.4);
      }
    },
  },
};

export const TEMPLATE_GROUPS = [
  { id: 'blank', name: 'ورق عادي' },
  { id: 'lined', name: 'ورق مسطر' },
  { id: 'grid', name: 'ورق مربعات' },
  { id: 'dotted', name: 'ورق منقط' },
  { id: 'edu', name: 'قوالب تعليمية' },
  { id: 'plan', name: 'قوالب تخطيط' },
  { id: 'special', name: 'قوالب متخصصة' },
];

export function drawTemplate(ctx, template, page) {
  if (!template || template.id === 'blank') return;
  const t = TEMPLATES[template.id];
  if (!t) return;
  const m = page.margin || { t: 48, r: 48, b: 48, l: 48 };
  t.draw(ctx, { W: page.width, H: page.height, m, color: template.color || '#c9d2e3', opts: template.opts || {} });
}
