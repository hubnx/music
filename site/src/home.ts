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
