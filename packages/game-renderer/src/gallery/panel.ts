import { LEVEL_IDS } from "../keys";
import {
  formatGalleryParams,
  GALLERY_FAMILIES,
  GALLERY_LOOKS,
  GALLERY_QUALITIES,
  PX_MAX,
  PX_MIN,
  type GalleryParams,
} from "./params";
import type { GalleryView } from "./views/types";

function select(options: readonly string[], value: string): HTMLSelectElement {
  const el = document.createElement("select");
  for (const option of options) {
    const o = document.createElement("option");
    o.value = option;
    o.textContent = option;
    el.append(o);
  }
  el.value = value;
  return el;
}

function row(text: string, control: HTMLElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.append(`${text} `, control);
  return label;
}

/** Edits the parameters and reloads with the new query string. `frozen` keeps `t=0` in the address. */
export function buildPanel(
  host: HTMLElement,
  params: GalleryParams,
  views: readonly GalleryView[],
  frozen: boolean,
  note: string,
): void {
  const view = select(
    views.map((v) => v.name),
    params.view,
  );
  const family = select(["all", ...GALLERY_FAMILIES], params.family);
  const theme = select(LEVEL_IDS, params.theme);
  const quality = select(GALLERY_QUALITIES, params.quality);
  const fit = document.createElement("input");
  fit.type = "checkbox";
  fit.checked = params.px === null;
  const px = document.createElement("input");
  px.type = "range";
  px.min = "30";
  px.max = "120";
  px.value = String(Math.min(Math.max(params.px ?? 70, 30), 120));
  const counter = document.createElement("input");
  counter.type = "checkbox";
  counter.checked = params.onCounter;

  const looks = document.createElement("div");
  looks.className = "looks";
  const boxes = GALLERY_LOOKS.map((look) => {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = params.looks === "all" || params.looks.includes(look);
    looks.append(row(look, box));
    return box;
  });

  const presets = select(["", ...views.flatMap((v) => v.presets.map((p) => p.name))], "");
  const apply = document.createElement("button");
  apply.textContent = "Apply";

  const go = (query: string): void => {
    location.search = query;
  };
  apply.addEventListener("click", () => {
    const checked = GALLERY_LOOKS.filter((_, i) => boxes[i]?.checked === true);
    const next: Partial<GalleryParams> = {
      view: view.value,
      family: family.value as GalleryParams["family"],
      looks: checked.length === GALLERY_LOOKS.length || checked.length === 0 ? "all" : checked,
      keys: params.keys,
      theme: theme.value as GalleryParams["theme"],
      quality: quality.value as GalleryParams["quality"],
      px: fit.checked ? null : Number(px.value),
      onCounter: counter.checked,
      level: params.level,
    };
    const query = formatGalleryParams(next);
    go(frozen ? `${query || "?"}${query ? "&" : ""}t=0` : query);
  });
  presets.addEventListener("change", () => {
    const preset = views.flatMap((v) => v.presets).find((p) => p.name === presets.value);
    if (preset) go(preset.params);
  });

  host.append(
    row("preset", presets),
    row("view", view),
    row("family", family),
    looks,
    row("theme", theme),
    row("quality", quality),
    row(`fit to canvas (else ${PX_MIN}-${PX_MAX} px/tile)`, fit),
    row("px/tile", px),
    row("on counter", counter),
    apply,
  );
  if (note) {
    const p = document.createElement("div");
    p.textContent = note;
    host.append(p);
  }
}
