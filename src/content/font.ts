import font from "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2?inline";

/** Adds the extension's typeface to the page. Passed as bytes, which a page's CSP can't block. */
export async function loadFont() {
  const bytes = Uint8Array.from(atob(font.split(",")[1]), (char) => char.charCodeAt(0));
  const face = new FontFace("LucidPages Sans", bytes, { weight: "400 900" });
  document.fonts.add(await face.load());
}
