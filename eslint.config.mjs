import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Norma 3.4's copy (never edited here): RailSection reads a ref while rendering its flyout (whether it was opened by
  // the keyboard). The rule is relaxed for that vendored file only; the fix belongs in Norma.
  { files: ["norma/charte/ds/RailNav.tsx"], rules: { "react-hooks/refs": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-ci/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".data/**",
    // Agent worktrees (each a full checkout) and end-to-end outputs (R-016).
    ".claude/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
