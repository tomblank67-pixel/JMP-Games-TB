/** QR-Code als SVG – die Bibliothek wird erst bei Bedarf nachgeladen. */
export async function qrSvg(text: string): Promise<string> {
  const { renderSVG } = await import("uqr");
  return renderSVG(text, { border: 2, whiteColor: "#ffffff", blackColor: "#000000" });
}
