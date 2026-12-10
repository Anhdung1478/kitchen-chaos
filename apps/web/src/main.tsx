import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { theme, themeToCssVariables } from "./ui/theme";
import "./ui/global.css";

for (const [name, value] of Object.entries(themeToCssVariables(theme))) {
  document.documentElement.style.setProperty(name, value);
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
