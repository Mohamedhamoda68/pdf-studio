// Rasterise a PDF.js page into a canvas that lives in the document.
// Rendering straight into an attached canvas makes Chrome paint text with a
// fallback font (Arabic comes out with broken letter joining), so the page is
// always drawn into a detached offscreen canvas first and then blitted in.
export function renderPageBitmap(page, viewport, target, { background = '#ffffff' } = {}) {
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, Math.floor(target.width));
  tmp.height = Math.max(1, Math.floor(target.height));
  const ratio = tmp.width / (viewport.width || 1);
  const scaled = page.getViewport({ scale: viewport.scale * ratio, rotation: viewport.rotation });
  const tctx = tmp.getContext('2d');
  let task = null;
  const promise = (async () => {
    try {
      if (background) { tctx.fillStyle = background; tctx.fillRect(0, 0, tmp.width, tmp.height); }
      task = page.render({ canvasContext: tctx, viewport: scaled });
      await task.promise;
      const ctx = target.getContext('2d', { alpha: false });
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = background || '#ffffff';
      ctx.fillRect(0, 0, tmp.width, tmp.height);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    } finally {
      tmp.width = 1; tmp.height = 1;
    }
  })();
  return { promise, cancel: () => { try { task?.cancel(); } catch {} } };
}
