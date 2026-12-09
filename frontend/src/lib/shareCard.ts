/** Turns a picture picked on someone's own device into the card used when an
 *  event link is shared: 1200 by 630, a small JPEG. A picture that is already
 *  about that shape is simply scaled to fill it. Any other shape (a tall poster
 *  from a phone) is shown whole in the middle, over a blurred, darkened copy of
 *  itself, so nothing is cut off. */

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

export type Box = { x: number; y: number; w: number; h: number };
export type CardLayout = {
  /** The whole card is filled from the picture (cropping a little). */
  background: Box;
  /** The picture shown whole in the middle, or null when it already fits. */
  foreground: Box | null;
};

/** Pictures between these shapes (width over height) just fill the card. */
const NEAR_CARD_MIN = 1.65;
const NEAR_CARD_MAX = 2.2;

export function fitLayout(sourceW: number, sourceH: number, W = CARD_WIDTH, H = CARD_HEIGHT): CardLayout {
  const ratio = sourceW / sourceH;
  // "cover": as large as needed to fill, centred, the overflow cropped
  const scale = Math.max(W / sourceW, H / sourceH);
  const bw = sourceW * scale;
  const bh = sourceH * scale;
  const background: Box = { x: (W - bw) / 2, y: (H - bh) / 2, w: bw, h: bh };
  if (ratio >= NEAR_CARD_MIN && ratio <= NEAR_CARD_MAX) return { background, foreground: null };
  // "contain": as large as fits, centred
  const fit = Math.min(W / sourceW, H / sourceH);
  const fw = sourceW * fit;
  const fh = sourceH * fit;
  return { background, foreground: { x: (W - fw) / 2, y: (H - fh) / 2, w: fw, h: fh } };
}

async function loadBitmap(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // fall back to an <img>
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("That file could not be read as a picture."));
    img.src = url;
  });
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

export type ShareCard = { base64: string; mimeType: "image/jpeg"; previewUrl: string };

/** Raw picture bytes can be large (a phone photo is several MB); the card is
 *  kept under about 900 KB by lowering the quality if needed. */
export async function makeShareCard(file: File): Promise<ShareCard> {
  const picture = await loadBitmap(file);
  try {
    if (!picture.width || !picture.height) throw new Error("That file could not be read as a picture.");
    const canvas = document.createElement("canvas");
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare the picture.");
    const layout = fitLayout(picture.width, picture.height);

    // Background: the picture filling the card. When it is shown whole on top,
    // blur it by shrinking and stretching (works in every browser) and darken it.
    if (layout.foreground) {
      const tiny = document.createElement("canvas");
      tiny.width = 24;
      tiny.height = 13;
      const tctx = tiny.getContext("2d");
      if (tctx) {
        tctx.imageSmoothingEnabled = true;
        tctx.drawImage(picture.source, 0, 0, tiny.width, tiny.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(tiny, 0, 0, CARD_WIDTH, CARD_HEIGHT);
      }
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
      const f = layout.foreground;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(picture.source, f.x, f.y, f.w, f.h);
    } else {
      const b = layout.background;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(picture.source, b.x, b.y, b.w, b.h);
    }

    let quality = 0.88;
    let dataUrl = canvas.toDataURL("image/jpeg", quality);
    while (dataUrl.length > 900_000 * 1.37 && quality > 0.4) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }
    return { base64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg", previewUrl: dataUrl };
  } finally {
    picture.close();
  }
}
