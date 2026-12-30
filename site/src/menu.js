// The documentation's menu: the part that is being read, a search in the titles, and closing on a phone.
const menu = document.querySelector("#menu");
const now = menu.querySelector('[aria-current="page"]');

// The part being read: the last title that went above the upper third of the window.
const parts = [...menu.querySelectorAll(".now li:not(.small) a")].map((link) => ({ link, title: document.getElementById(decodeURIComponent(link.hash.slice(1))) }));
let marked = null;
function mark() {
  const end = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const read = parts.filter((p) => p.title.getBoundingClientRect().top < innerHeight / 3);
  // At the end of a page its last titles can't go that high: the one that was asked for counts, or the last.
  const asked = parts.find((p) => p.link.hash === location.hash && p.title.getBoundingClientRect().top >= 0);
  const link = (end ? asked ?? parts.at(-1) : read.at(-1))?.link ?? null;
  if (link === marked) return;
  marked?.removeAttribute("aria-current");
  link?.setAttribute("aria-current", "true");
  marked = link;
  if (link) show(link);
}
/** Scrolls the menu alone, when `link` is out of its sight. */
function show(link) {
  const [a, b] = [link.getBoundingClientRect(), menu.getBoundingClientRect()];
  if (b.height > 0 && (a.top < b.top + 80 || a.bottom > b.bottom - 20)) menu.scrollTop += a.top - b.top - b.height / 3;
}
let asked = 0;
const later = () => { asked ||= requestAnimationFrame(() => { asked = 0; mark(); }); };
addEventListener("scroll", later, { passive: true });
addEventListener("resize", later);
addEventListener("hashchange", later);
show(now);
mark();

// The search: pages and their parts, by title.
const box = document.createElement("div");
box.className = "find";
box.innerHTML = '<input type="search" aria-label="Find a section" placeholder="Find a section" autocomplete="off" spellcheck="false">';
const none = Object.assign(document.createElement("p"), { className: "none", textContent: "No section has this in its title.", hidden: true });
none.setAttribute("role", "status");
menu.prepend(box, none);
const input = box.firstChild;
if (matchMedia("(hover: hover)").matches) input.placeholder += "  /";
const flat = (t) => t.toLowerCase().replaceAll(/\s+/g, " ").trim();
function find() {
  const words = flat(input.value).split(" ").filter(Boolean);
  const fits = (text) => words.every((w) => flat(text).includes(w));
  menu.classList.toggle("finding", words.length > 0);
  for (const page of menu.querySelectorAll(".group > ul > li")) {
    const itself = fits(page.firstElementChild.textContent);
    let some = false;
    for (const part of page.querySelectorAll("li")) {
      part.hidden = words.length > 0 && !fits(part.textContent);
      some ||= !part.hidden;
    }
    page.hidden = words.length > 0 && !itself && !some;
  }
  for (const group of menu.querySelectorAll(".group")) group.hidden = !group.querySelector(":scope > ul > li:not([hidden])");
  none.hidden = Boolean(menu.querySelector(".group:not([hidden])"));
}
input.addEventListener("input", find);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") [...menu.querySelectorAll(".group a")].find((a) => a.checkVisibility() && flat(input.value).split(" ").every((w) => flat(a.textContent).includes(w)))?.click();
  if (e.key === "Escape" && input.value) {
    e.preventDefault();
    input.value = "";
    find();
  }
});
addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input, textarea, [contenteditable]")) return;
  if (!menu.checkVisibility()) menu.showPopover();
  e.preventDefault();
  input.focus();
});

// On a phone the menu covers the page: a link to a part of the same page closes it.
const close = Object.assign(document.createElement("button"), { type: "button", className: "close", textContent: "Close" });
close.addEventListener("click", () => menu.hidePopover());
box.append(close);
menu.addEventListener("click", (e) => { if (e.target.closest("a") && menu.matches(":popover-open")) menu.hidePopover(); });
menu.addEventListener("toggle", (e) => { if (e.newState === "open") show(marked ?? now); });
