/**
 * The picture a link to any page shows where it's shared (YouTube descriptions, Reddit, X, Discord, messages): one card
 * for the whole site, `public/og.png`, made from a demo film's frame by `engine/share_picture.py`. Every page gets it
 * at build time (vite.config.ts › prerender), so no page is shared without one (the test chat's report, 2026-12-01).
 */
export const SHARE_PICTURE = {
  path: "/og.png",
  width: 1200,
  height: 630,
  alt: "hubnx Music's window, a song's lyrics lit as it plays",
} as const;

/** The page with the share picture's tags before </head>, unless it names a picture of its own. */
export function withSharePicture(html: string, siteUrl: string): string {
  if (/<meta\s+property="og:image"/.test(html)) return html;
  const tags = [
    `<meta property="og:image" content="${siteUrl}${SHARE_PICTURE.path}" />`,
    `<meta property="og:image:width" content="${SHARE_PICTURE.width}" />`,
    `<meta property="og:image:height" content="${SHARE_PICTURE.height}" />`,
    `<meta property="og:image:alt" content="${SHARE_PICTURE.alt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].map((tag) => `    ${tag}\n`).join("");
  if (!html.includes("</head>")) throw new Error("SHARE_PICTURE_NO_HEAD: a page without </head> can't carry its share picture");
  return html.replace("</head>", `${tags}  </head>`);
}
