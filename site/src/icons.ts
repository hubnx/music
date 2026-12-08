/** The tab icon and the phone home-screen icon every page links, drawn
 * from music/brand/favicon.svg by app/scripts/render-icons.ts. */
export function renderIconLinks(): string {
  return `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />`;
}
