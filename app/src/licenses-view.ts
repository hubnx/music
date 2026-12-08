/**
 * The open-source licenses, in the app and offline (as every Hub Nexus app carries them: the notices travel
 * with every copy): opened from Settings › About, and from Help › Open-source Licenses on the Mac. The lists are made
 * from the shipped files (electron/licenses.ts): what the app itself carries, then Python and its packages as they're on
 * this computer. Each entry opens to its full text; its "Source code" link opens in the browser, and Chromium's notices,
 * too long for the list, open as the file the app ships beside itself.
 */
import { button, element } from "./dom.ts";
import type { MusicApi } from "./shared/app-api.ts";
import { words } from "./words.ts";

export async function openLicenses(api: MusicApi): Promise<void> {
  const text = words.licensesView;
  const dialog = element("dialog", { className: "licenses-dialog", attributes: { "aria-labelledby": "licenses-heading" } });
  const body = element("div", { className: "licenses-body" }, element("p", { textContent: text.loading }));
  const done = button(words.done, () => dialog.close(), "primary");
  dialog.replaceChildren(element("h2", { id: "licenses-heading", textContent: text.heading }), body,
    element("div", { className: "actions dialog-actions" }, done));
  // A list's links leave for the browser through the app, which opens only those it gave this view; the window itself
  // never navigates (electron/main.ts).
  body.addEventListener("click", (event) => {
    const link = (event.target as Element).closest("a");
    if (!link || !body.contains(link)) return;
    event.preventDefault();
    void api.openLicenseSource(link.href).catch((error: unknown) => console.error("license_source_not_opened", error));
  });
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
  done.focus();
  try {
    const shown = await api.licenses();
    const section = (heading: string, ...content: Node[]) => element("section", { className: "licenses-section" }, element("h3", { textContent: heading }), ...content);
    const list = (html: string) => {
      const holder = element("div");
      holder.innerHTML = html; // made by the app's build and its own notices reader, every text escaped (licenses.ts)
      return holder;
    };
    body.replaceChildren(
      element("p", { textContent: text.intro }),
      section(text.builtIn, list(shown.builtIn)),
      ...(shown.chromium ? [section(text.chromium, element("p", { textContent: text.chromiumNote }),
        button(text.openChromium, () => void api.openChromiumNotices().catch((error: unknown) => console.error("chromium_notices_not_opened", error))))] : []),
      shown.python
        ? section(shown.python.from === "carried" ? text.pythonCarried : text.pythonSetup, list(shown.python.html))
        : section(text.pythonSetup, element("p", { textContent: text.pythonNotYet })),
    );
  } catch (error) {
    console.error("licenses_not_shown", error);
    body.replaceChildren(element("p", { textContent: text.failed }));
  }
}
