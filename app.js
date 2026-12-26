import { createSignalRunController } from "./src/features/signal-run/signal-run-controller.js";

const liveRegion = document.querySelector("#live-region");
const storageBanner = document.querySelector("#storage-banner");

function announce(message) {
  liveRegion.textContent = "";
  window.requestAnimationFrame(() => {
    liveRegion.textContent = message;
  });
}

function showStorageError(message) {
  storageBanner.textContent = message;
  storageBanner.hidden = false;
  announce(message);
}

const controller = createSignalRunController({ announce, showStorageError });
void controller.init();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) controller.pauseOnHidden();
});
window.addEventListener("pagehide", () => controller.pauseOnHidden());
window.addEventListener("blur", () => controller.pauseOnHidden());

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    showStorageError(
      error?.message || "Pulse Grid offline support could not be enabled.",
    );
  });
}
