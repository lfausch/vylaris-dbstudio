// thumb.js – Vorschaubilder für Dateien (.vylarisdb, .vylarisworkflow) und Vorlagen.
// Bilder werden im Browser auf 480 x 300 Pixel verkleinert und als kleine Data-URL gespeichert.

export const THUMB_W = 480;
export const THUMB_H = 300;
export const THUMB_MAX = 200000;

export const isThumb = (t) => typeof t === 'string' && t.length <= THUMB_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(t);

function toDataURL(canvas) {
  // erst WebP, dann JPEG in sinkender Qualität, bis das Bild klein genug ist
  for (const [type, qs] of [['image/webp', [0.86, 0.72, 0.58]], ['image/jpeg', [0.86, 0.72, 0.58, 0.45]]]) {
    for (const q of qs) {
      const url = canvas.toDataURL(type, q);
      if (url.startsWith(`data:${type}`) && url.length <= THUMB_MAX * 0.9) return url;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.35);
}

function drawCover(img, bg = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = THUMB_W; c.height = THUMB_H;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  const k = Math.max(THUMB_W / img.width, THUMB_H / img.height);
  const w = img.width * k, h = img.height * k;
  x.drawImage(img, (THUMB_W - w) / 2, (THUMB_H - h) / 2, w, h);
  return c;
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
    img.src = src;
  });
}

/** Bilddatei (PNG, JPEG, WebP, GIF, SVG) in ein Vorschaubild umwandeln. */
export async function fileToThumb(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Bitte eine Bilddatei wählen (PNG, JPEG, WebP, GIF).');
  if (file.size > 12 * 1024 * 1024) throw new Error('Das Bild ist zu gross (maximal 12 MB).');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return toDataURL(drawCover(img));
  } finally { URL.revokeObjectURL(url); }
}

/** SVG-Text (z. B. das Diagramm) in ein Vorschaubild umwandeln; das Bild wird eingepasst, nicht beschnitten. */
export async function svgToThumb(svg, width, height, bg = '#f7f8fc') {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = THUMB_W; c.height = THUMB_H;
    const x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
    const w = width || img.width, h = height || img.height;
    const k = Math.min((THUMB_W - 24) / w, (THUMB_H - 24) / h, 1.5);
    x.drawImage(img, (THUMB_W - w * k) / 2, (THUMB_H - h * k) / 2, w * k, h * k);
    return toDataURL(c);
  } finally { URL.revokeObjectURL(url); }
}

/** Öffnet den Dateidialog und liefert ein Vorschaubild oder null. */
export function pickThumb() {
  return new Promise((resolve, reject) => {
    const fi = document.createElement('input');
    fi.type = 'file'; fi.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    fi.style.display = 'none';
    fi.addEventListener('change', async () => {
      const f = fi.files[0];
      fi.remove();
      if (!f) return resolve(null);
      try { resolve(await fileToThumb(f)); } catch (e) { reject(e); }
    });
    fi.addEventListener('cancel', () => { fi.remove(); resolve(null); });
    document.body.appendChild(fi);
    fi.click();
  });
}

/** HTML für die Anzeige eines Vorschaubildes (oder eines Platzhalters mit Symbol). */
export function thumbHTML(thumb, icon = 'bx-data', esc = (s) => s) {
  return thumb && isThumb(thumb)
    ? `<span class="thumb"><img src="${esc(thumb)}" alt="" loading="lazy"></span>`
    : `<span class="thumb ph"><i class="bx ${icon}"></i></span>`;
}
