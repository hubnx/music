/**
 * The guide's own pages on this site, made from Hub Nexus's feed of the publication
 * (scripts/build-guide.ts writes them into guide/). The guide is written in music/local/guide/ and
 * published on Hub Nexus at hubnx.com/c/music-guide; showing it here, rather than in a frame, lets
 * search engines rank this site for it, and hubnx.com names these pages as canonical. The feed's
 * article HTML is cleaned to an allowlist: it comes from a site where others can propose edits, and
 * it lands in our pages. typing's guide-pages.ts is the reference.
 */
import sanitizeHtml from "sanitize-html";
import { APP_NAME, FORMER_NAMES } from "../../app/src/shared/app-api.ts";
import { escapeHtml } from "./html.ts";

export interface FeedPage {
  slug: string;
  title: string;
  description: string;
  updatedAt: string;
  /** The page on hubnx.com. */
  url: string;
  /** The article without its title; empty when `sensitive`. */
  html: string;
  /** Not for re-publishing: link to `url` instead. */
  sensitive?: boolean;
}

export interface GuideFeed {
  publication: { slug: string; title: string; description: string; url: string };
  pages: FeedPage[];
}

/** A picture copied to this site, so pages load it from here at its known size. */
export interface GuideImage {
  src: string;
  width?: number;
  height?: number;
}

export const GUIDE_HOME = "/guide/";

/** Titles on hubnx.com are unique across the whole site and become addresses, so each page there
 * starts with the app's name; our own pages are inside the app's site and drop it, an earlier name too, as pages
 * published before a rename keep it until they're retitled. */
const APP_PREFIXES = [APP_NAME, ...FORMER_NAMES].map((name) => `${name}: `);

export function shortTitle(title: string): string {
  const prefix = APP_PREFIXES.find((candidate) => title.startsWith(candidate));
  return prefix ? title.slice(prefix.length) : title;
}

export function guidePagePath(slug: string): string {
  return `${GUIDE_HOME}${slug}/`;
}

/** The pages this site shows itself; a sensitive page is only linked. */
export function shownPages(feed: GuideFeed): FeedPage[] {
  return feed.pages.filter((page) => !page.sensitive);
}

const TAGS = ["h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "li", "a", "img", "strong", "em", "code", "pre", "kbd", "blockquote",
  "table", "thead", "tbody", "tr", "th", "td", "br", "hr", "figure", "figcaption"];
const HEADING_IDS = Object.fromEntries(["h2", "h3", "h4", "h5", "h6"].map((tag) => [tag, ["id"]]));

/**
 * The feed's article, safe to put in our page: only plain tags and links (its headings start at h2,
 * under the page's h1 title), our own links made relative, and each picture swapped for its copy
 * here when one is given.
 */
export function cleanArticle(html: string, siteUrl: string, images: ReadonlyMap<string, GuideImage> = new Map()): string {
  return sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: { a: ["href"], img: ["src", "alt", "width", "height", "loading", "decoding"], th: ["colspan", "rowspan", "scope"], td: ["colspan", "rowspan"], ...HEADING_IDS },
    allowedSchemes: ["https", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        const own = href === siteUrl || href.startsWith(`${siteUrl}/`);
        return { tagName, attribs: { href: own ? href.slice(siteUrl.length) || "/" : href } };
      },
      img: (tagName, attribs) => {
        const copy = images.get(attribs.src ?? "");
        if (!copy) return { tagName, attribs };
        const swapped: sanitizeHtml.Attributes = { src: copy.src, alt: attribs.alt ?? "" };
        if (copy.width && copy.height) Object.assign(swapped, { width: String(copy.width), height: String(copy.height) });
        return { tagName, attribs: { ...swapped, loading: "lazy", decoding: "async" } };
      },
    },
  });
}

/** The pictures a cleaned article shows, to copy here before the final clean. */
export function imageSources(cleanedHtml: string): string[] {
  return [...new Set([...cleanedHtml.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/g)].map((match) => match[1]!.replaceAll("&amp;", "&")))];
}

function pageHead({ title, description, path, type }: { title: string; description: string; path: string; type: "website" | "article" }): string {
  return `<!doctype html>
<!-- Written by scripts/build-guide.ts from Hub Nexus's feed. Edit music/local/guide/, republish, then run pnpm guide. -->
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="${type}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="%SITE_URL%${path}" />
    <link rel="canonical" href="%SITE_URL%${path}" />
    <!--robots-->
    <!--icons-->
    <link rel="stylesheet" href="/src/styles.css" />`;
}

const PAGE_TOP = `
  </head>
  <body>
    <!--header-->
    <main>
      <article class="document guide">`;

const PAGE_END = `
      </article>
    </main>
    <!--footer-->
  </body>
</html>
`;

/** `/guide/`: the guide's title, what it covers, and its pages in reading order. */
export function renderGuideContents(feed: GuideFeed): string {
  const items = feed.pages
    .map((page) => {
      const href = page.sensitive ? page.url : guidePagePath(page.slug);
      return `
          <li><a href="${escapeHtml(href)}">${escapeHtml(shortTitle(page.title))}</a><span>${escapeHtml(page.description)}</span></li>`;
    })
    .join("");
  return `${pageHead({ title: feed.publication.title, description: feed.publication.description, path: GUIDE_HOME, type: "website" })}${PAGE_TOP}
        <h1>${escapeHtml(feed.publication.title)}</h1>
        <p class="lead">${escapeHtml(feed.publication.description)}</p>
        <ol class="guide-contents">${items}
        </ol>${PAGE_END}`;
}

/** `/guide/<slug>/`: one page, its title as the h1, with the pages before and after it. */
export function renderGuidePage(feed: GuideFeed, slug: string, articleHtml: string): string {
  const pages = shownPages(feed);
  const at = pages.findIndex((page) => page.slug === slug);
  const page = pages[at];
  if (!page) throw new Error(`GUIDE_PAGE_UNKNOWN: ${slug}`);
  const previous = pages[at - 1];
  const next = pages[at + 1];
  const path = guidePagePath(page.slug);
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: APP_NAME, item: "%SITE_URL%/" },
      { "@type": "ListItem", position: 2, name: feed.publication.title, item: `%SITE_URL%${GUIDE_HOME}` },
      { "@type": "ListItem", position: 3, name: shortTitle(page.title), item: `%SITE_URL%${path}` },
    ],
  };
  // The last page's way on is the download. The first has no "Previous": the line above its title
  // already links the contents.
  const after = next
    ? `<a class="guide-next" rel="next" href="${guidePagePath(next.slug)}"><span>Next</span>${escapeHtml(shortTitle(next.title))}</a>`
    : `<a class="guide-next" href="/#download"><span>Next</span>Get ${escapeHtml(APP_NAME)}</a>`;
  const before = previous
    ? `<a class="guide-previous" rel="prev" href="${guidePagePath(previous.slug)}"><span>Previous</span>${escapeHtml(shortTitle(previous.title))}</a>`
    : "";
  const title = shortTitle(page.title);
  // The tab and the search result add the guide's name to the short title.
  return `${pageHead({ title: `${title} · ${feed.publication.title}`, description: page.description, path, type: "article" })}
    <script type="application/ld+json">${JSON.stringify(crumbs).replaceAll("<", "\\u003c")}</script>${PAGE_TOP}
        <p class="guide-crumb"><a href="${GUIDE_HOME}">${escapeHtml(feed.publication.title)}</a> · Page ${at + 1} of ${pages.length}</p>
        <h1>${escapeHtml(title)}</h1>
        <div class="guide-article">${articleHtml}</div>
        <nav class="guide-pager" aria-label="Guide pages">${before}${after}</nav>${PAGE_END}`;
}
