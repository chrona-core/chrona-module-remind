import { css, javascript } from "./page-bundle.js";

export const PAGE = {
  id: "main", title: "提醒", description: "查看提醒状态和下次触发时间。",
  localizations: { en: { title: "Reminders", description: "Check reminder status and when reminders are next due." } },
  layout: "document", icon: "bell",
  tools: ["list"], javascript, css,
};
