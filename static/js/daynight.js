/** Persistent appearance preference, with live system and cross-tab updates. */
(() => {
  const key = "zxt:theme";
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const controls = [...document.querySelectorAll("[data-theme-select]")];
  const valid = value => ["day", "night", "system"].includes(value) ? value : "system";
  let preference = "system";
  try { preference = valid(localStorage.getItem(key)); } catch (_) {}
  function apply() {
    const theme = preference === "system" ? (media.matches ? "night" : "day") : preference;
    document.documentElement.dataset.theme = theme;
    controls.forEach(control => { control.value = preference; });
    window.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
  }
  controls.forEach(control => control.addEventListener("change", () => {
    preference = valid(control.value);
    try { localStorage.setItem(key, preference); } catch (_) {}
    apply();
  }));
  media.addEventListener("change", () => { if (preference === "system") apply(); });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) { preference = valid(event.newValue); apply(); }
  });
  document.querySelectorAll(".site-nav a").forEach(link => {
    if (!link.hash && (location.pathname === link.pathname || (link.pathname !== "/" && location.pathname.startsWith(link.pathname)))) {
      link.setAttribute("aria-current", "page");
    }
  });
  apply();
})();
