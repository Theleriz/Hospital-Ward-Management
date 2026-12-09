import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./heroui.css";
import { applyStoredLang, useLang } from "./i18n";
import "./index.css";
import { applyStoredTheme } from "./theme";

applyStoredTheme();
applyStoredLang();

/** Re-renders the whole app when the language changes; screen state is kept. */
function Root() {
  useLang();
  return <App />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
