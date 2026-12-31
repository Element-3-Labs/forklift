// What `forklift look` has the project's script run in the page, with any browser tool: one expression, which gives the visible controls
// with their places. Nothing is judged here (look.mjs does).
(() => {
  const CONTROLS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"], [role="menuitem"], [role="combobox"], [contenteditable="true"], [onclick]';
  const all = [];
  const collect = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.matches(CONTROLS)) all.push(el);
      if (el.shadowRoot) collect(el.shadowRoot);
    }
  };
  collect(document);
  const up = (el) => el.assignedSlot || el.parentElement || (el.getRootNode().host ?? null);
  const page = document.scrollingElement || document.documentElement;
  const scrolls = (el, style, axis) => {
    if (el === page) return axis === "y" && page.scrollHeight > innerHeight + 1 && !/hidden|clip/.test(getComputedStyle(document.documentElement).overflowY) && !/hidden|clip/.test(getComputedStyle(document.body).overflowY);
    return /auto|scroll/.test(axis === "x" ? style.overflowX : style.overflowY) && (axis === "x" ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1);
  };
  const found = [];
  for (const el of all) {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
    let [scrollX, scrollY, fixed, inert, seen, pins] = [false, false, false, false, 1, 0];
    // From the control outwards: what cuts it off, and what can bring it into view.
    let position = getComputedStyle(el).position;
    for (let at = el; at; at = up(at)) {
      const style = getComputedStyle(at);
      seen *= Number(style.opacity);
      if (at.inert || at.getAttribute("aria-hidden") === "true") inert = true;
      if (at !== el && at !== page && at !== document.body && !fixed && !(position === "absolute" && style.position === "static")) {
        const box = at.getBoundingClientRect();
        if (style.overflowX !== "visible") [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
        if (style.overflowY !== "visible") [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
        scrollX ||= scrolls(at, style, "x");
        scrollY ||= scrolls(at, style, "y");
        position = style.position;
      }
      if (style.position === "fixed") fixed = true;
      if (/fixed|sticky/.test(style.position)) pins++;
    }
    if (!fixed) scrollY ||= scrolls(page, null, "y");
    if (inert || seen < 0.05 || right - left < 2 || bottom - top < 2) continue;
    const label = (el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || el.title || el.getAttribute("name") || el.id || "").trim().replace(/\s+/g, " ").slice(0, 50);
    found.push({ el, name: `${el.getAttribute("role") || el.tagName.toLowerCase()}${label ? ` "${label}"` : ""}`, left, top, right, bottom, scrollX, scrollY, pins });
  }
  // One inside another belongs to it, and so does a control and its label.
  const holds = (a, b) => {
    for (let at = b; at; at = up(at)) if (at === a) return true;
    return false;
  };
  return {
    width: innerWidth,
    height: innerHeight,
    controls: found.map(({ el, ...c }, i) => ({ ...c, with: found.flatMap((o, n) => (n !== i && (holds(el, o.el) || holds(o.el, el)) ? [n] : [])) })),
  };
})()
