/** A QR code, drawn as SVG: the one module that knows uqr (MIT), so replacing it touches this file alone. Dark squares
 * on white in both themes, as phone cameras read best, with the quiet border the standard asks for. */
import { encode } from "uqr";

const SVG = "http://www.w3.org/2000/svg";

export function qrCode(text: string, label: string): SVGSVGElement {
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  const light = document.createElementNS(SVG, "rect");
  light.setAttribute("width", String(size));
  light.setAttribute("height", String(size));
  light.setAttribute("fill", "#ffffff");
  const dark = document.createElementNS(SVG, "path");
  dark.setAttribute("fill", "#000000");
  dark.setAttribute("d", data.flatMap((row, y) => row.map((on, x) => on ? `M${x},${y}h1v1h-1z` : "")).join(""));
  svg.append(light, dark);
  return svg;
}
