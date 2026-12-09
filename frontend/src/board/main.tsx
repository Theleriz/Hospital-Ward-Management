import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { applyStoredLang, setLang } from "../i18n";
import CorridorBoard from "./CorridorBoard";
import "./board.css";

// A wall screen has no one to press the switch: ?lang=en in its address sets the language
const requested = new URLSearchParams(window.location.search).get("lang");
if (requested === "en" || requested === "ru") setLang(requested);
applyStoredLang();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CorridorBoard />
  </StrictMode>,
);
