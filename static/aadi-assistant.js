(() => {
  const button = document.querySelector("#aadi-assistant-button");
  const panel = document.querySelector("#aadi-assistant-panel");
  const closeButton = document.querySelector("#aadi-assistant-close");
  const frame = document.querySelector("#aadi-app-frame");

  if (!button || !panel || !closeButton || !frame) return;

  function closePanel() {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.focus();
  }

  button.addEventListener("click", () => {
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    if (frame.getAttribute("src") === "about:blank") {
      frame.src = "/aadi-embed/";
    }
    closeButton.focus();
  });

  closeButton.addEventListener("click", closePanel);
  panel.addEventListener("click", (event) => {
    if (event.target === panel) closePanel();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) closePanel();
  });
})();
