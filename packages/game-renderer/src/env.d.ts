// Vite injects these at build time and under Vitest. The package's tsconfig loads no Vite typings, so the parts
// this package uses are declared here.
interface ImportMeta {
  readonly env?: { readonly DEV?: boolean };
  glob(
    pattern: string,
    options: { readonly query: "?raw"; readonly import: "default"; readonly eager: true },
  ): Record<string, string>;
}
