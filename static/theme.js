(() => {
  const key = "wordlearn-theme";
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    root.dataset.theme = theme;
    themeColor.content = theme === "light" ? "#f6f7f3" : "#141b18";
  }

  try {
    applyTheme(localStorage.getItem(key) === "light" ? "light" : "dark");
  } catch {
    applyTheme("dark");
  }

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("theme-toggle");

    function updateToggle() {
      const dark = root.dataset.theme === "dark";
      toggle.setAttribute("aria-pressed", String(dark));
      toggle.title = dark ? "Passer au thème clair" : "Passer au thème sombre";
    }

    updateToggle();
    toggle.addEventListener("click", () => {
      const theme = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(theme);
      updateToggle();
      try {
        localStorage.setItem(key, theme);
      } catch {
        // The current page still uses the selected theme if storage is unavailable.
      }
    });

    window.addEventListener("storage", event => {
      if (event.key === key || event.key === null) {
        applyTheme(event.newValue === "light" ? "light" : "dark");
        updateToggle();
      }
    });
  });
})();
