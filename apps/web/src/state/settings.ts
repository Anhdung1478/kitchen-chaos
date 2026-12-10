import { create } from "zustand";
import { useLanguage } from "../i18n/language";
import { api } from "../net/api";
import { DEFAULT_SETTINGS, type SettingsDto } from "../net/protocol";

export { DEFAULT_SETTINGS };

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface SettingsState {
  value: SettingsDto;
  /** True once the logged-in player's settings were loaded; only then are changes saved. */
  loaded: boolean;
  saveStatus: SaveStatus;
  load(): Promise<void>;
  update(patch: (v: SettingsDto) => SettingsDto): void;
  retrySave(): Promise<void>;
  reset(): void;
}

/** Milliseconds after the last change before the settings are sent to the server. */
export const SAVE_DEBOUNCE_MS = 600;

let applier: (v: SettingsDto) => void = () => undefined;

/** Registers the function that applies settings to the engine (audio volumes). Called on every change. */
export function setSettingsApplier(fn: (v: SettingsDto) => void): void {
  applier = fn;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let saveSeq = 0;

function cancelTimer(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

export const useSettings = create<SettingsState>()((set, get) => {
  async function save(): Promise<void> {
    cancelTimer();
    const seq = ++saveSeq;
    set({ saveStatus: "saving" });
    const result = await api.putSettings(get().value);
    if (seq !== saveSeq) return; // a newer save superseded this one
    set({ saveStatus: result.ok ? "saved" : "error" });
  }

  function scheduleSave(): void {
    cancelTimer();
    timer = setTimeout(() => void save(), SAVE_DEBOUNCE_MS);
  }

  return {
    value: { ...DEFAULT_SETTINGS, language: useLanguage.getState().lang },
    loaded: false,
    saveStatus: "idle",

    async load() {
      const result = await api.getSettings();
      if (!result.ok) return;
      const settings = result.data.settings;
      cancelTimer();
      set({ value: settings, loaded: true, saveStatus: "idle" });
      useLanguage.getState().setLang(settings.language);
      applier(settings);
    },

    update(patch) {
      const next = patch(get().value);
      set({ value: next });
      if (next.language !== useLanguage.getState().lang) {
        useLanguage.getState().setLang(next.language);
      }
      applier(next);
      if (get().loaded) scheduleSave();
    },

    retrySave: save,

    reset() {
      cancelTimer();
      saveSeq++;
      const value = { ...DEFAULT_SETTINGS, language: useLanguage.getState().lang };
      set({ value, loaded: false, saveStatus: "idle" });
      applier(value);
    },
  };
});

// One source of truth for the language: the language store. A change made through it
// (the language switcher) is mirrored into the settings and saved when logged in.
useLanguage.subscribe((state) => {
  const { value } = useSettings.getState();
  if (state.lang === value.language) return;
  useSettings.getState().update((v) => ({ ...v, language: state.lang }));
});
