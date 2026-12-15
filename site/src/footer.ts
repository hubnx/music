import { WEBSITE_PAGES } from "../../app/src/shared/app-api.ts";

/** The footer every page shares. The maker is in the header, said once. The code's home is on every page (decided
 * 2026-12-14: the GitHub repo linked wherever the app is talked about), with no star count until it has 100. */
export function renderFooter(): string {
  return `<footer class="site-footer">
      <a href="/guide/">Guide</a>
      <a href="${WEBSITE_PAGES.github}">GitHub</a>
      <a href="/about/">About Hub Nexus</a>
      <a href="/feedback/">Feedback</a>
      <a href="/privacy/">Privacy</a>
      <a href="/terms/">Terms</a>
      <a href="/licenses/">Licenses</a>
    </footer>`;
}
