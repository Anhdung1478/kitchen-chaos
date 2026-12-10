// Vite's module glob, as the gallery uses it (the library's env.d.ts declares only the ?raw form).
interface ImportMeta {
  glob(pattern: string, options: { readonly eager: true }): Record<string, unknown>;
}
