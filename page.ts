import { readFileSync } from "node:fs";
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const meta = JSON.parse(read("./meta.json"));
const css = read("./dist/page.css"), javascript = read("./dist/page.js");

export const PAGE = {
  id: "main", title: meta.title, description: meta.descriptionEn, ...('icon' in meta ? { icon: meta.icon } : {}),
  localizations: { "zh-CN": { title: meta.titleZh, description: meta.description } },
  layout: "document",
  tools: ["list"], javascript, css,
};
