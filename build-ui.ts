import { join } from "node:path";
import { buildChronaPage } from "@chrona/web-ui/build-page";

const { javascript, css } = await buildChronaPage({ entry: join(import.meta.dir, "page-ui.tsx"), module: "remind", css: `
.ui-item-title-line { flex-wrap: wrap; gap: 4px 8px; }
.ui-item-title, .ui-item-subtitle { white-space: normal; overflow-wrap: anywhere; }
@container chrona-page (max-width: 36rem) {
  .ui-item-row { grid-template-columns: minmax(0, 1fr); gap: 3px; }
  .ui-item-trailing { justify-content: start; }
}
` });
await Bun.write(join(import.meta.dir, "page-bundle.js"), `export const javascript = ${JSON.stringify(javascript)};
export const css = ${JSON.stringify(css ?? "")};
`);
