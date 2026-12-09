/** Shrinks a big picture (a phone photo can be several MB) to a sensible size
 *  before it is uploaded: no wider than `maxWidth`, as a JPEG. Pictures that are
 *  already small are only re-saved, never enlarged. */

export function scaledSize(width: number, height: number, maxWidth: number): { width: number; height: number } {
  if (width <= maxWidth) return { width, height };
  const scale = maxWidth / width;
  return { width: maxWidth, height: Math.round(height * scale) };
}

export async function resizeForUpload(file: File, maxWidth = 1400, quality = 0.9): Promise<{ base64: string; mimeType: "image/jpeg" }> {
  let bitmap: ImageBitmap | null = null;
  const url = URL.createObjectURL(file);
  try {
    let source: CanvasImageSource;
    let w: number;
    let h: number;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      source = bitmap;
      w = bitmap.width;
      h = bitmap.height;
    } catch {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("That file could not be read as a picture."));
        img.src = url;
      });
      source = img;
      w = img.naturalWidth;
      h = img.naturalHeight;
    }
    if (!w || !h) throw new Error("That file could not be read as a picture.");
    const size = scaledSize(w, h, maxWidth);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare the picture.");
    ctx.fillStyle = "#ffffff"; // a PNG with a see-through background becomes white, not black
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, size.width, size.height);
    let q = quality;
    let dataUrl = canvas.toDataURL("image/jpeg", q);
    while (dataUrl.length > 3_400_000 * 1.37 && q > 0.4) {
      q -= 0.1;
      dataUrl = canvas.toDataURL("image/jpeg", q);
    }
    return { base64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
  } finally {
    bitmap?.close();
    URL.revokeObjectURL(url);
  }
}
