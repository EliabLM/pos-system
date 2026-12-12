import { createRequire } from "module";
import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import { commentPolicy } from "../scripts/lint/no-comments.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const require = createRequire(import.meta.url);

const compat = new FlatCompat({
  baseDirectory: __dirname,
  resolvePluginsRelativeTo: dirname(require.resolve("eslint-config-next/package.json")),
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  commentPolicy(),
  {
    files: ["**/*.example.tsx"],
    rules: { "react/no-unescaped-entities": "off" },
  },
  {
    ignores: [
      ".next/**/*",
      "node_modules/**/*",
      "dist/**/*",
      "next-env.d.ts",
      "e2e/.report/**/*",
      "e2e/.results/**/*",
    ],
  },
];

export default eslintConfig;
