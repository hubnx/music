import { describe, expect, it } from "vitest";
import { cleanArticle, imageSources, renderGuidePage, shortTitle, type GuideFeed } from "../src/guide-pages.ts";

const SITE = "https://music.hubnx.com";

describe("the guide's articles from Hub Nexus's feed", () => {
  it("keep plain tags and drop anything that could run or style", () => {
    const cleaned = cleanArticle('<h2 id="a">A</h2><p onclick="x()">Hi <script>alert(1)</script><style>p{}</style><em>there</em></p>', SITE);
    expect(cleaned).toBe('<h2 id="a">A</h2><p>Hi <em>there</em></p>');
  });

  it("make our own links relative and leave others as they are", () => {
    const cleaned = cleanArticle(`<a href="${SITE}/#download">Get it</a> <a href="https://hubnx.com/">Hub Nexus</a> <a href="javascript:alert(1)">x</a>`, SITE);
    expect(cleaned).toBe('<a href="/#download">Get it</a> <a href="https://hubnx.com/">Hub Nexus</a> <a>x</a>');
  });

  it("swap each picture for its copy here, sized", () => {
    const images = new Map([["https://www.hubnx.com/i/1.png", { src: "/guide/images/abc.png", width: 640, height: 400 }]]);
    const html = '<img src="https://www.hubnx.com/i/1.png" alt="The setup screen" />';
    expect(imageSources(cleanArticle(html, SITE))).toEqual(["https://www.hubnx.com/i/1.png"]);
    expect(cleanArticle(html, SITE, images)).toBe('<img src="/guide/images/abc.png" alt="The setup screen" width="640" height="400" loading="lazy" decoding="async" />');
  });

  it("drop the app's name from a title on our own pages", () => {
    expect(shortTitle("Songbrew: Your first song")).toBe("Your first song");
    expect(shortTitle("Your first song")).toBe("Your first song");
    expect(shortTitle("hubnx Music: Your first song")).toBe("Your first song"); // the name since 0.1.45
  });
});

describe("a guide page", () => {
  const feed: GuideFeed = {
    publication: { slug: "music-guide", title: "Songbrew guide", description: "How to.", url: "https://www.hubnx.com/c/music-guide" },
    pages: [
      { slug: "one", title: "Songbrew: One", description: "First.", updatedAt: "2026-11-10", url: "https://www.hubnx.com/nodes/one", html: "<p>1</p>" },
      { slug: "two", title: "Songbrew: Two", description: "Second.", updatedAt: "2026-11-10", url: "https://www.hubnx.com/nodes/two", html: "<p>2</p>" },
    ],
  };

  it("is canonical to itself, links the pages around it, and the last leads to the download", () => {
    const first = renderGuidePage(feed, "one", "<p>1</p>");
    expect(first).toContain('<link rel="canonical" href="%SITE_URL%/guide/one/" />');
    expect(first).toContain('rel="next" href="/guide/two/"');
    expect(first).not.toContain("guide-previous");
    const last = renderGuidePage(feed, "two", "<p>2</p>");
    expect(last).toContain('rel="prev" href="/guide/one/"');
    expect(last).toContain('href="/#download"');
    expect(last).toContain("<title>Two · Songbrew guide</title>");
  });
});
