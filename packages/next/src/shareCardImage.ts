// An SVG Image on the SkyScribe CDN (skyscribe-app ADR 0119) is stored as
// <did>/<uuid>/image.svg, with its Raster Copies beside it. Social networks
// don't accept SVG in a share card, so the Open Graph and Twitter images use
// the 1200px Raster Copy instead. Any other address is used as it is. Same
// rule as @skyscribe-sdk/core's generateDocumentMeta and skyscribe-site.
const SVG_IMAGE = /^(https:\/\/cdn\.skyscribe\.app\/[^?#]+\/)image\.svg$/;

export function shareCardImageUrl(imageUrl: string): string {
  const svg = SVG_IMAGE.exec(imageUrl);
  return svg ? `${svg[1]}1200.webp` : imageUrl;
}
