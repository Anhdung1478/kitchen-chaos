import "./browserValidation";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./ui/fonts";
import { loadBackdrops } from "./ui/Backdrop";
import { loadPictures } from "./ui/pictures";
import { loadTitleArt } from "./ui/TitleArt";
import "./ui/tokens.css";
import "./ui/global.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

loadTitleArt();
loadBackdrops();
loadPictures();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
