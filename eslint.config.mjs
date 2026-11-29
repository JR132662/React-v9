import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Legacy SpiritRealm code uses `any` widely; each file is typed properly as later plans rework it. New code must not add `any`. Remove a file from this list when it is typed.
    files: [
      "convex/channels.ts",
      "convex/directMessages.ts",
      "convex/members.ts",
      "convex/messages.ts",
      "convex/notifications.ts",
      "convex/search.ts",
      "convex/userSettings.ts",
      "convex/workspaces.ts",
      "src/app/workspaces/\\[workspaceId\\]/activity/page.tsx",
      "src/app/workspaces/\\[workspaceId\\]/channel/\\[channelId\\]/page.tsx",
      "src/app/workspaces/\\[workspaceId\\]/dms/page.tsx",
      "src/app/workspaces/\\[workspaceId\\]/members/\\[memberId\\]/page.tsx",
      "src/app/workspaces/\\[workspaceId\\]/preferences-modal.tsx",
      "src/app/workspaces/\\[workspaceId\\]/threads/page.tsx",
      "src/app/workspaces/\\[workspaceId\\]/toolbar.tsx",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
