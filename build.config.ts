export const buildConfig = {
  "steps": [
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "index.ts",
      "inputs": [
        "bun.lock",
        "index.ts",
        "package.json",
        "page.ts",
        "reminders.ts",
        "rules.ts"
      ],
      "outputs": ["index.ts"]
    },
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "test.ts",
      "inputs": [
        "bun.lock",
        "package.json",
        "reminders.test.ts",
        "reminders.ts",
        "rules.ts",
        "test.ts"
      ],
      "outputs": ["test.ts"]
    },
    {
      "type": "page",
      "target": "browser",
      "toolchain": "1.4.5",
      "entry": "page-ui.tsx",
      "inputs": [
        "bun.lock",
        "package.json",
        "page-ui.tsx",
        "page.css"
      ],
      "outputs": [
        "dist/page.js",
        "dist/page.css"
      ],
      "styles": ["page.css"],
      "sha256": "39f8f76b7eeb6e0237117c8af563b48ed3dab648546980a467b249186416d5a8"
    }
  ]
};
