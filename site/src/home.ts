/**
 * Marks the download for the visitor's computer. A browser can't tell an Apple chip from an Intel
 * one, so every Mac gets the Mac card marked; the card lists the Macs that work. An iPad calls
 * itself a Mac too, but has a touch screen; an Android phone calls itself Linux.
 */
const platform = (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform ?? navigator.platform;
const mac = /mac/i.test(platform) && navigator.maxTouchPoints < 2;
const linux = /linux/i.test(platform) && !/android/i.test(`${platform} ${navigator.userAgent}`);
const system = mac ? "mac" : /win/i.test(platform) ? "windows" : linux ? "linux" : null;
const card = system ? document.querySelector<HTMLElement>(`.download[data-system="${system}"]`) : null;
if (card) {
  card.classList.add("for-you");
  card.querySelector<HTMLElement>(".yours")?.removeAttribute("hidden");
}

/**
 * The example songs: one player for all of them, our own play and pause on each row with the time it has reached,
 * as the app's setup screen plays them (app/src/setup-view.ts › exampleSongs). Without this script each row's link
 * opens its song.
 */
const player = new Audio();
player.preload = "none";
const rows = [...document.querySelectorAll<HTMLElement>(".example")].flatMap((row) => {
  const link = row.querySelector<HTMLAnchorElement>("a.play");
  const time = row.querySelector<HTMLElement>(".example-time");
  return link && time ? [{ row, link, time, title: link.dataset.title ?? "" }] : [];
});
const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
function showPlayer(): void {
  for (const { row, link, time, title } of rows) {
    const current = player.src === link.href;
    const playing = current && !player.paused;
    row.classList.toggle("playing", playing);
    link.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${title}`);
    time.textContent = current && player.currentTime > 0 ? minutes(player.currentTime) : "";
  }
}
for (const { link } of rows) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    if (player.src === link.href && !player.paused) return player.pause();
    if (player.src !== link.href) player.src = link.href;
    player.play().catch((error: unknown) => {
      // Offline, most likely: the row goes back to Play rather than showing a song that never starts.
      console.error("example_play_failed", link.href, error);
      player.removeAttribute("src");
      player.load();
      showPlayer();
    });
  });
}
for (const change of ["play", "pause", "ended", "timeupdate"]) player.addEventListener(change, showPlayer);

/** The app's "who owns my songs" link lands on its answer (app-api.ts › yourSongs): a closed answer is opened. */
function openAskedQuestion(): void {
  const asked = location.hash ? document.getElementById(location.hash.slice(1)) : null;
  if (asked instanceof HTMLDetailsElement) asked.open = true;
}
openAskedQuestion();
addEventListener("hashchange", openAskedQuestion);
