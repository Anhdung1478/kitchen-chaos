import "./browserValidation";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./ui/fonts";
import { loadPictures } from "./ui/pictures";
import "./ui/tokens.css";
import "./ui/global.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

loadPictures();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
