import { join } from "node:path";
import { buildChronaPage } from "./build-page.js";

const { javascript, css } = await buildChronaPage({ entry: join(import.meta.dir, "page-ui.tsx"), module: "remind" });
await Bun.write(join(import.meta.dir, "page-bundle.js"), `export const javascript = ${JSON.stringify(javascript)};
export const css = ${JSON.stringify(css ?? "")};
`);
