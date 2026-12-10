import { create } from "zustand";

export interface ToastItem {
  id: number;
  variant: "info" | "success" | "warning" | "error";
  text: string;
}

const MAX_VISIBLE = 3;

interface ToastState {
  items: ToastItem[];
  push(variant: ToastItem["variant"], text: string): number;
  dismiss(id: number): void;
}

let nextId = 1;

/** The toast queue: at most 3 are kept, the oldest is dropped first. */
export const useToasts = create<ToastState>()((set) => ({
  items: [],
  push: (variant, text) => {
    const id = nextId++;
    set((s) => ({ items: [...s.items, { id, variant, text }].slice(-MAX_VISIBLE) }));
    return id;
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
