import { expect, test } from "bun:test";
import fc from "fast-check";
import { nextOccurrence, scheduleRuleSchema } from "./rules";

const newYork = "America/New_York";

test("an at rule normalizes its offset and fires strictly after the reference instant", () => {
  const rule = scheduleRuleSchema.parse({ kind: "at", at: "2026-11-10T08:00:00+08:00" });
  expect(nextOccurrence(rule, new Date("2026-11-09T23:59:59.999Z"), "Asia/Shanghai")?.toISOString())
    .toBe("2026-11-10T00:00:00.000Z");
  expect(nextOccurrence(rule, new Date("2026-11-10T00:00:00.000Z"), "Asia/Shanghai")).toBeNull();
  expect(nextOccurrence(rule, new Date("2026-11-10T00:00:00.001Z"), "Asia/Shanghai")).toBeNull();
});

test.each([
  ["the last millisecond before a daily wall time", { kind: "daily", time: "08:00" }, "2026-11-09T23:59:59.999Z", "Asia/Shanghai", "2026-11-10T00:00:00.000Z"],
  ["a weekly match exactly at the reference time", { kind: "weekly", days: [2, 4], time: "08:00" }, "2026-11-10T00:00:00Z", "Asia/Shanghai", "2026-11-12T00:00:00.000Z"],
  ["a daily wall time skipped in spring", { kind: "daily", time: "02:30" }, "2026-03-08T06:59:00Z", newYork, "2026-03-09T06:30:00.000Z"],
  ["a weekly wall time skipped in spring", { kind: "weekly", days: [0], time: "02:30" }, "2026-03-08T06:59:00Z", newYork, "2026-03-15T06:30:00.000Z"],
  ["the first autumn 01:30", { kind: "daily", time: "01:30" }, "2026-11-01T05:29:59.999Z", newYork, "2026-11-01T05:30:00.000Z"],
  ["the second autumn 01:30", { kind: "daily", time: "01:30" }, "2026-11-01T05:30:00Z", newYork, "2026-11-01T06:30:00.000Z"],
  ["the next day after both autumn occurrences", { kind: "daily", time: "01:30" }, "2026-11-01T06:30:00Z", newYork, "2026-11-02T06:30:00.000Z"],
  ["elapsed time across the spring jump", { kind: "every", minutes: 5 }, "2026-03-08T06:58:10.123Z", newYork, "2026-03-08T07:03:10.123Z"],
] as const)("nextOccurrence handles %s", (_name, input, after, timezone, expected) => {
  const rule = scheduleRuleSchema.parse(input);
  expect(nextOccurrence(rule, new Date(after), timezone)?.toISOString()).toBe(expected);
});

test.each([
  ["an unknown kind", { kind: "monthly", time: "08:00" }],
  ["a date-time without an offset", { kind: "at", at: "2026-11-10T08:00:00" }],
  ["an impossible calendar date", { kind: "at", at: "2026-02-29T08:00:00Z" }],
  ["unexpected fields", { kind: "at", at: "2026-11-10T08:00:00Z", time: "08:00" }],
  ["an out-of-range hour", { kind: "daily", time: "24:00" }],
  ["an out-of-range minute", { kind: "daily", time: "00:60" }],
  ["an empty weekday list", { kind: "weekly", days: [], time: "08:00" }],
  ["an out-of-range weekday", { kind: "weekly", days: [7], time: "08:00" }],
  ["a fractional weekday", { kind: "weekly", days: [1.5], time: "08:00" }],
  ["too many weekdays", { kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6, 0], time: "08:00" }],
  ["a fractional interval", { kind: "every", minutes: 5.5 }],
] as const)("scheduleRuleSchema rejects %s", (_name, input) => {
  expect(scheduleRuleSchema.safeParse(input).success).toBe(false);
});

test("nextOccurrence rejects an invalid clock or timezone", () => {
  const rule = scheduleRuleSchema.parse({ kind: "daily", time: "08:00" });
  expect(() => nextOccurrence(rule, new Date(NaN), "UTC")).toThrow("无效日期");
  expect(() => nextOccurrence(rule, new Date("2026-11-10T00:00:00Z"), "missing-zone")).toThrow(RangeError);
});

test("[REMIND-002] intervals require positive whole minutes, without an inferred range", () => {
  for (const minutes of [1, 4, 10081]) expect(scheduleRuleSchema.parse({ kind: "every", minutes })).toEqual({ kind: "every", minutes });
  const minutes = fc.integer({ max: 0 });
  fc.assert(fc.property(minutes, value => {
    expect(scheduleRuleSchema.safeParse({ kind: "every", minutes: value }).success).toBe(false);
  }));
});

test("generated recurring schedules advance strictly from each occurrence", () => {
  const minutes = fc.integer({ min: 5, max: 10080 });
  const wallMinute = fc.integer({ min: 0, max: 1439 });
  const rules = fc.oneof(
    minutes.map(value => ({ kind: "every", minutes: value })),
    wallMinute.map(value => {
      const hour = String(Math.floor(value / 60)).padStart(2, "0");
      const minute = String(value % 60).padStart(2, "0");
      return { kind: "daily", time: `${hour}:${minute}` };
    }),
  );
  const start = Date.parse("2026-10-31T00:00:00Z");
  fc.assert(fc.property(rules, fc.integer({ min: 0, max: 2 * 86_400_000 }), (input, offset) => {
    const rule = scheduleRuleSchema.parse(input);
    let after = new Date(start + offset);
    for (let step = 0; step < 3; step++) {
      const next = nextOccurrence(rule, after, newYork)!;
      expect(next.getTime()).toBeGreaterThan(after.getTime());
      if (rule.kind === "every") expect(next.getTime() - after.getTime()).toBe(rule.minutes * 60_000);
      after = next;
    }
  }), { numRuns: 40 });
});
