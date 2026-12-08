/**
 * Builds elements in code. Text goes in as text, never parsed as HTML, so lyrics and titles can't
 * inject anything into the window.
 */
type Child = Node | string | null | false | undefined;
type Properties<Tag extends keyof HTMLElementTagNameMap> = Partial<
  Omit<HTMLElementTagNameMap[Tag], "className" | "attributes" | "dataset">
> & {
  className?: string;
  dataset?: Record<string, string>;
  attributes?: Record<string, string>;
};

export function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Properties<Tag> = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  const { dataset, attributes, ...rest } = properties;
  Object.assign(made, rest);
  for (const [key, value] of Object.entries(dataset ?? {})) made.dataset[key] = value;
  for (const [key, value] of Object.entries(attributes ?? {})) made.setAttribute(key, value);
  for (const child of children) if (child) made.append(child);
  return made;
}

export function button(label: string, onClick: () => void, className = ""): HTMLButtonElement {
  return element("button", { type: "button", className, textContent: label, onclick: onClick });
}

/** A button that opens the browser: marked ↗, and said so to screen readers. */
export function browserButton(label: string, onClick: () => void, marks: { mark: string; spoken: string }): HTMLButtonElement {
  return element("button", {
    type: "button",
    textContent: `${label} ${marks.mark}`,
    onclick: onClick,
    attributes: { "aria-label": `${label} ${marks.spoken}` },
  });
}

/**
 * Draws a part of the window again, and if focus was on a control in it, puts focus back on the same control: the one
 * with the same `data-focus-key`, else the same name, else the one in the same place. A redraw the person didn't ask
 * for (the best take first's extra take arriving) then never drops a keyboard or screen-reader user to the window's top
 * (the accessibility check, 2026-11-30).
 */
export function redrawKeepingFocus(part: HTMLElement, redraw: () => void): void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !part.contains(focused)) return redraw();
  const controls = () => [...part.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary, [tabindex]")];
  const place = controls().indexOf(focused);
  const key = focused.dataset.focusKey;
  const name = focused.getAttribute("aria-label") ?? focused.textContent;
  redraw();
  const now = controls();
  const same = (key ? now.find((control) => control.dataset.focusKey === key) : undefined)
    ?? now.find((control) => (control.getAttribute("aria-label") ?? control.textContent) === name)
    ?? now[Math.min(place, now.length - 1)];
  same?.focus();
}

export function required<Found extends Element>(selector: string, root: ParentNode = document): Found {
  const found = root.querySelector<Found>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

/** Play or pause, drawn, not typed: a glyph would render differently on each system. */
export function playIcon(shape: "play" | "pause"): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", shape === "play" ? "M8 5v14l11-7z" : "M6 5h4v14H6zM14 5h4v14h-4z");
  svg.append(path);
  return svg;
}
