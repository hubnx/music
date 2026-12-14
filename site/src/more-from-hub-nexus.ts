/** The other Hub Nexus apps, listed once here for the home page and the About page (a copy of
 * Hub Nexus's one list of live apps). Only apps that are live and public, every one on both pages:
 * a sibling left off the home page gets no link from this site at all where search engines look first. */
interface OtherApp {
  name: string;
  url: string;
  blurb: string; // after the name, with its own punctuation (": free…", ", for agencies: …")
  more?: string; // a sentence the About page adds
}

const OTHER_APPS: OtherApp[] = [
  { name: "hubnx Video", url: "https://video.hubnx.com",
    blurb: ": a free video editor that captions your talk, cuts the long pauses and makes vertical shorts." },
  { name: "hubnx Agent", url: "https://agent.hubnx.com",
    blurb: ": a free, open-source AI agent for your computer: it uses your ChatGPT plan, a key or a free local AI, asks before it acts, and shows what it did." },
  { name: "hubnx Typing", url: "https://typing.hubnx.com", // Finger Trainer until 2026-11-19
    blurb: ": free touch-typing practice that names the finger for every key." },
  { name: "hubnx Globe", url: "https://globe.hubnx.com/", // Grid Globe until 2026-11-19
    blurb: ": a free 3D world map with MGRS and UTM grids: fly from space to any street and read the coordinates under your cursor." },
  { name: "Write", url: "https://www.hubnx.com/apps/write",
    blurb: ": a free writing app for your computer, for Mac and Linux; Windows soon.",
    more: " It works offline, saves plain Markdown files, needs no account, and publishes to Hub Nexus only when you choose." },
  { name: "hubnx Desk", url: "https://desk.hubnx.com", // Second Shift until 2026-11-20
    blurb: ", for agencies: an AI front desk that agencies set up for the local businesses they serve." },
];

const link = (app: OtherApp) => `<a href="${app.url}"><strong>${app.name}</strong></a>`;

/** Under the home page's "More from Hub Nexus": one line per app. */
export function renderMoreOnHome(): string {
  return OTHER_APPS.map((app) => `<p>${link(app)}${app.blurb}</p>`).join("\n        ");
}

/** The About page's list items after the app's own. */
export function renderMoreOnAbout(): string {
  return OTHER_APPS.map((app) => `<li>${link(app)}${app.blurb}${app.more ?? ""}</li>`).join("\n          ");
}
