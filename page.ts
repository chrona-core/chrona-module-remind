import { css, javascript } from "./page-bundle.js";
import meta from "./meta.json";

export const PAGE = {
  id: "main", title: meta.title, description: meta.descriptionEn, ...('icon' in meta ? { icon: meta.icon } : {}),
  localizations: { "zh-CN": { title: meta.titleZh, description: meta.description } },
  layout: "document",
  tools: ["list"], javascript, css,
};
