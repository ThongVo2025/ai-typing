// Ambient wildcard module declaration for image assets imported into renderer entries
// (Vite handles these imports at build time; this just satisfies tsc --noEmit).
// Must stay a "global script" (no top-level import/export) — a wildcard `declare module`
// only registers as a true ambient module when the file has no import/export statements.
declare module '*.png' {
  const src: string;
  export default src;
}
