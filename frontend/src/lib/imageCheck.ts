/** Is this address really a picture? The browser is asked to load it as one, so
 *  a web page (a ChatGPT or Google Photos share link, say), a file that has
 *  moved or a typo is caught before it is saved. Anything that can't be
 *  loaded within the time counts as "not a picture". */

export type ImageLoader = (url: string) => Promise<boolean>;

const browserLoader: ImageLoader = (url) =>
  new Promise((resolve) => {
    if (typeof Image === "undefined") return resolve(true); // not in a browser: nothing to check with
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = url;
  });

export async function imageLoads(url: string, load: ImageLoader = browserLoader, timeoutMs = 10_000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([load(url), timeout]);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const NOT_A_PICTURE_MESSAGE =
  "The share picture address doesn't open as a picture. Use a /images/… path from the site, or a link straight to an image file (it usually ends in .jpg or .png). A page that merely shows a picture, like a ChatGPT or Google Photos link, won't work.";
