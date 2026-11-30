import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles/world.css";
import "./styles/shell.css";
import "./styles/companion.css";
import "./styles/orbit.css";
import "./styles/parts.css";
import "./styles/case.css";
import "./styles/screens.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
