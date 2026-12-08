/** The footer every page shares. The maker is in the header, said once. */
export function renderFooter(): string {
  return `<footer class="site-footer">
      <a href="/guide/">Guide</a>
      <a href="/about/">About Hub Nexus</a>
      <a href="/feedback/">Feedback</a>
      <a href="/privacy/">Privacy</a>
      <a href="/terms/">Terms</a>
      <a href="/licenses/">Licenses</a>
    </footer>`;
}
