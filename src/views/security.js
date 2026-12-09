// Security: real AES-256 PDF encryption and decryption with qpdf compiled to
// WebAssembly. Everything runs in the browser; the file never leaves the device.
import { h, download, pickFiles } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';

let instancePromise = null;
let counter = 0;

async function qpdf() {
  if (!instancePromise) {
    instancePromise = (async () => {
      const mod = await import('../../vendor/qpdf/qpdf.mjs');
      const messages = [];
      const inst = await mod.default({
        locateFile: (f) => new URL('vendor/qpdf/' + f, location.href).href,
        noInitialRun: true,
        print: (s) => messages.push(s),
        printErr: (s) => messages.push(s),
      });
      inst.__messages = messages;
      return inst;
    })();
  }
  return instancePromise;
}

/** AES-256 encrypt with a user (open) password and an owner (permissions) password. */
export async function encryptPdf(bytes, { userPassword, ownerPassword = null } = {}) {
  const inst = await qpdf();
  const id = ++counter;
  const inp = `enc-in-${id}.pdf`;
  const out = `enc-out-${id}.pdf`;
  inst.FS.writeFile(inp, bytes);
  try {
    inst.callMain(['--encrypt', userPassword, ownerPassword || userPassword, '256', '--', inp, out]);
    if (!inst.FS.readdir('/').includes(out)) throw new Error((inst.__messages || []).slice(-1)[0] || 'فشل التشفير');
    return inst.FS.readFile(out);
  } finally {
    try { inst.FS.unlink(inp); } catch { /* ignore */ }
    try { inst.FS.unlink(out); } catch { /* ignore */ }
  }
}

/** Remove the password from a locked PDF; throws when the password is wrong. */
export async function decryptPdf(bytes, { password }) {
  const inst = await qpdf();
  const id = ++counter;
  const inp = `dec-in-${id}.pdf`;
  const out = `dec-out-${id}.pdf`;
  inst.FS.writeFile(inp, bytes);
  try {
    inst.callMain([`--password=${password}`, '--decrypt', inp, out]);
    if (!inst.FS.readdir('/').includes(out)) {
      const msg = (inst.__messages || []).slice(-1)[0] || '';
      throw new Error(/password/i.test(msg) ? 'كلمة السر غلط' : (msg || 'فشل فك القفل'));
    }
    return inst.FS.readFile(out);
  } finally {
    try { inst.FS.unlink(inp); } catch { /* ignore */ }
    try { inst.FS.unlink(out); } catch { /* ignore */ }
  }
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'الأمان' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'تشفير PDF بكلمة سر AES-256 وفك القفل، كله جوّه المتصفح. الملف وكلمة السر مابيخرجوش من جهازك.' }),
  ]));

  const userPass = h('input', { class: 'input', type: 'password', placeholder: 'كلمة السر لفتح الملف' });
  const ownerPass = h('input', { class: 'input', type: 'password', placeholder: 'كلمة سر المالك (اختياري)' });
  const encBtn = h('button', { class: 'btn btn-primary', text: 'قفل الملف' });
  const encStatus = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  encBtn.onclick = async () => {
    if (!tab) return toastWarn('افتح ملف PDF الأول');
    const pw = userPass.value.trim();
    if (pw.length < 4) return toastWarn('كلمة السر قصيرة: ٤ حروف على الأقل');
    if (encBtn.disabled) return;
    encBtn.disabled = true;
    encBtn.textContent = 'جاري القفل…';
    try {
      const locked = await encryptPdf(tab.bytes, { userPassword: pw, ownerPassword: ownerPass.value.trim() || null });
      download(new Blob([locked], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-locked.pdf', 'application/pdf');
      encStatus.textContent = `تم القفل: ${tab.name} (${(tab.bytes.byteLength / 1024).toFixed(0)} كيلوبايت ← ${(locked.byteLength / 1024).toFixed(0)} كيلوبايت) بتشفير AES-256.`;
      toastOk('تم قفل الملف');
    } catch (e) { toastErr(e?.message || 'فشل القفل'); } finally {
      encBtn.disabled = false;
      encBtn.textContent = 'قفل الملف';
    }
  };

  wrap.append(h('div', { class: 'card', style: { marginBottom: '16px' } }, [
    h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, [
      h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(ICONS.shield || ICONS.file, 20) }),
      h('h3', { style: { margin: '0' }, text: 'قفل المستند المفتوح' }),
    ]),
    h('p', { class: 'small muted', style: { margin: '6px 0 12px' }, text: tab ? `${tab.name} (${tab.numPages} صفحة)` : 'مفيش مستند مفتوح — افتح ملف من القارئ الأول.' }),
    h('div', { style: { display: 'grid', gap: '8px', maxWidth: '420px' } }, [userPass, ownerPass]),
    h('div', { style: { marginTop: '10px' } }, [encBtn]),
    encStatus,
  ]));

  let lockedFile = null;
  const decPass = h('input', { class: 'input', type: 'password', placeholder: 'كلمة السر' });
  const pickBtn = h('button', { class: 'btn btn-sm', text: 'اختيار ملف مقفل' });
  const decLabel = h('div', { class: 'small muted', text: 'لم يتم اختيار ملف' });
  const decBtn = h('button', { class: 'btn btn-primary', text: 'فك القفل وتنزيل' });
  const decStatus = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  pickBtn.onclick = async () => {
    const [f] = await pickFiles({ accept: '.pdf,application/pdf', multiple: false });
    lockedFile = f || null;
    decLabel.textContent = f ? f.name : 'لم يتم اختيار ملف';
  };
  decBtn.onclick = async () => {
    if (!lockedFile) return toastWarn('اختار ملف مقفل الأول');
    if (!decPass.value) return toastWarn('اكتب كلمة السر');
    if (decBtn.disabled) return;
    decBtn.disabled = true;
    decBtn.textContent = 'جاري فك القفل…';
    try {
      const bytes = new Uint8Array(await lockedFile.arrayBuffer());
      const open = await decryptPdf(bytes, { password: decPass.value });
      download(new Blob([open], { type: 'application/pdf' }), lockedFile.name.replace(/\.pdf$/i, '') + '-unlocked.pdf', 'application/pdf');
      decStatus.textContent = `اتفك القفل: ${lockedFile.name} (${(bytes.byteLength / 1024).toFixed(0)} كيلوبايت ← ${(open.byteLength / 1024).toFixed(0)} كيلوبايت).`;
      toastOk('اتفك القفل');
    } catch (e) {
      decStatus.textContent = '';
      toastErr(e?.message || 'فشل فك القفل');
    } finally {
      decBtn.disabled = false;
      decBtn.textContent = 'فك القفل وتنزيل';
    }
  };

  wrap.append(h('div', { class: 'card' }, [
    h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, [
      h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(ICONS.shield || ICONS.file, 20) }),
      h('h3', { style: { margin: '0' }, text: 'فك قفل ملف' }),
    ]),
    h('p', { class: 'small muted', style: { margin: '6px 0 12px' }, text: 'اختار ملف PDF مقفل بكلمة سر، اكتب الكلمة، وهينزل نسخة مفتوحة. الكلمة الغلط بترجع خطأ ومبتفتحش الملف.' }),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [pickBtn, decPass, decBtn]),
    decLabel,
    decStatus,
    h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'المحرك: qpdf مُترجم إلى WebAssembly (١.٣ ميجا) جوّه التطبيق. التشفير AES-256. مفيش أي ملف بيتبعت لسيرفر.' }),
  ]));
  return () => {};
}
