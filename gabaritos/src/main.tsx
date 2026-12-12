import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import PortalGate from "./portal/PortalGate";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PortalGate>
      <App />
    </PortalGate>
  </StrictMode>,
);

// Funciona sem internet depois do primeiro acesso (somente na versão publicada)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
