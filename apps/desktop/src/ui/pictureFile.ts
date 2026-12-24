/* What the app and the website need of a picture to share; no store. */

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${btoa(binary)}`;
}

/** The picture's file name: `name` without what Windows does not allow in
 *  a file name. */
export function pictureFileName(name: string) {
  const clean = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // i18n-exempt: a file name, the player's name and the brand.
  return `${clean || "PlayCounter"} - PlayCounter.png`;
}
