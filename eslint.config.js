import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/.wrangler/**", "**/node_modules/**"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ["web/**/*.tsx"], ...reactHooks.configs.flat.recommended },
);
