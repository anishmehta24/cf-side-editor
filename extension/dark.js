// The choice is also kept in the page's own storage, which can be read before the first paint.
(() => {
  const apply = (dark) => {
    document.documentElement.classList.toggle("cfse-dark", dark);
    try { localStorage.setItem("cfse-dark", dark ? "1" : "0"); } catch { /* storage blocked */ }
  };
  let quick = null;
  try { quick = localStorage.getItem("cfse-dark"); } catch { /* storage blocked */ }
  document.documentElement.classList.toggle("cfse-dark", quick !== "0");
  chrome.storage.local.get({ dark: true }).then((s) => apply(s.dark));
  chrome.storage.onChanged.addListener((c) => { if (c.dark) apply(c.dark.newValue); });
})();
