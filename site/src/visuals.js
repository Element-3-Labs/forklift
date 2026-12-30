// The visuals play once, when they come into view. Without this file they show their final state.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!still && "IntersectionObserver" in window) {
  const seen = new IntersectionObserver((all) => {
    for (const { isIntersecting, target } of all) {
      if (!isIntersecting) continue;
      target.classList.remove("wait");
      seen.unobserve(target);
    }
  }, { threshold: 0.35 });
  for (const f of document.querySelectorAll(".feature figure")) {
    if (f.getBoundingClientRect().top < innerHeight) continue; // seen already: it plays by itself
    f.classList.add("wait");
    seen.observe(f);
  }
}
