import { defineModule } from "chrona";
import { z } from "zod";

const metadata = {
  schema: 1,
  title: "Reminders",
  titleZh: "提醒",
  description: "创建一次性或重复提醒。",
  descriptionEn: "Schedule one-time or repeating reminders.",
  category: "Productivity",
  categoryZh: "效率工具",
  icon: "clock"
} as const;

export default defineModule({
  name: "remind",
  version: "0.1.0",
  description: "提醒：在用户指定的时间（一次、每天、每周或间隔）通知用户一段文字。",

  dependencies: {
    "web.pages": { version: "^1.0.0" },
    "notify.delivery": { version: "^1.0.0", optional: true, feature: "提醒通知投递", uses: ["notify.send", "notify.receipt-status"] },
  },

  runtime: { keepAlive: true },

  data: { schema: 2, storage: { reminders: { kind: "sqlite" } } },

  tools: {
    create: {
      description: "Create a one-time or recurring reminder. Matching requests reuse the reminder unless cancelled. A fresh request after cancellation creates a new key; replaying the original routed call does not.",
      idempotent: true,
      input: z.strictObject({
        rule: z.union([
          z.strictObject({
            kind: z.enum(["at"]),
            at: z.string().describe("Future ISO 8601 date-time with an explicit UTC offset, such as 2027-01-15T09:00:00+08:00. Z is accepted for UTC."),
          }),
          z.strictObject({
            kind: z.enum(["daily"]),
            time: z.string().describe("Local time in 24-hour HH:mm format, from 00:00 to 23:59."),
          }),
          z.strictObject({
            kind: z.enum(["weekly"]),
            days: z.array(z.int().min(0).max(6)).describe("One to seven weekdays. Sunday is 0 and Saturday is 6."),
            time: z.string().describe("Local time in 24-hour HH:mm format, from 00:00 to 23:59."),
          }),
          z.strictObject({
            kind: z.enum(["every"]),
            minutes: z.int().positive().describe("Elapsed minutes between reminders."),
          }),
        ]).describe("Schedule rule. Use one of the structured objects."),
        text: z.string().describe("What the user is reminded of."),
        label: z.string().describe("Short title in the user's language."),
        until: z.string().describe("Optional inclusive cutoff as an ISO 8601 date-time with an explicit UTC offset or Z. Must be at or after the first occurrence.").optional(),
        timezone: z.string().describe("IANA time zone for daily or weekly local times, such as Asia/Shanghai. Defaults to the host time zone.").optional(),
      }),
      output: z.strictObject({ key: z.string(), nextAt: z.string().nullable(), status: z.string().nullable() }),
    },
    list: {
      description: "List non-cancelled reminders, or only scheduled ones with upcoming. Non-sent occurrences include their notification ID when known. With limit, pass nextOffset as offset.",
      idempotent: true,
      input: z.strictObject({
        upcoming: z.boolean().optional(),
        limit: z.int().positive().optional(),
        offset: z.int().min(0).optional(),
      }),
      output: z.strictObject({
        nextOffset: z.int().optional(),
        reminders: z.array(z.strictObject({
            key: z.string(),
            label: z.string().nullable(),
            text: z.string(),
            rule: z.looseObject({}),
            status: z.string(),
            nextAt: z.string().nullable(),
            deliveries: z.array(z.strictObject({ at: z.string(), id: z.string().nullable(), status: z.string(), reason: z.string().nullable() })).optional(),
          })),
      }),
    },
    cancel: {
      description: "Cancel the reminder with that key; { cancelled: false } when there is none.",
      idempotent: true,
      input: z.strictObject({ key: z.string() }),
      output: z.strictObject({ cancelled: z.boolean() }),
    },
  },

  page: {
    entry: "page-ui.tsx",
    styles: ["page.css"],
    title: metadata.title,
    localizations: { "zh-CN": { title: metadata.titleZh, description: metadata.description } },
    description: metadata.descriptionEn,
    icon: metadata.icon,
    layout: "document",
    tools: ["list"],
  },

  build: { tests: ["test.ts"] },

  metadata,
});
