import { expect, spyOn, test } from "bun:test";
import fc from "fast-check";
import { ZodError } from "zod";
import { reminderInput, runOfflineChecks, withReminderStore } from "./reminders.test";

const now = new Date("2026-11-10T00:00:00Z");
const at = { kind: "at", at: "2026-11-10T00:05:00.000Z" } as const;
const every = { kind: "every", minutes: 5 } as const;
const unexpectedDelivery = async () => { throw new Error("Unexpected notification"); };

test("Remind owns recurrence, durable delivery and unknown-stop recovery without kernel schedules", runOfflineChecks);

test("create trims text and label, returns the same reminder, and allows nextAt equal to until", async () => {
  await withReminderStore(unexpectedDelivery, ({ store }) => {
    const input = reminderInput(at, { label: "  Break ", text: " Stand up  ", until: at.at });
    const created = store.create(input, now);
    expect(created).toEqual({ key: expect.any(String), status: "active", nextAt: at.at });
    expect(store.create({ ...input, label: "Break", text: "Stand up" }, new Date(at.at))).toEqual(created);
    expect(store.list()).toEqual({ reminders: [{ ...created, label: "Break", text: "Stand up", rule: at }] });
  });
});

test("create rejects malformed inputs and inactive time ranges before saving a reminder", async () => {
  await withReminderStore(unexpectedDelivery, ({ store }) => {
    const input = reminderInput(at);
    const invalidFields = [
      [{ rule: "{" }, ZodError],
      [{ rule: JSON.stringify(at) }, ZodError],
      [{ rule: { kind: "every", minutes: 4 } }, ZodError],
      [{ rule: " ".repeat(1001) }, ZodError],
      [{ label: " " }, ZodError],
      [{ label: "x".repeat(201) }, ZodError],
      [{ text: " " }, ZodError],
      [{ text: "x".repeat(10001) }, ZodError],
      [{ timezone: "" }, ZodError],
      [{ timezone: "missing-zone" }, RangeError],
      [{ until: "2026-11-10" }, ZodError],
      [{ until: "2026-11-10T00:04:59.999Z" }, /提醒时间/],
      [{ unexpected: true }, ZodError],
    ] as const;
    for (const [fields, error] of invalidFields) expect(() => store.create({ ...input, ...fields }, now)).toThrow(error);
    expect(() => store.create(input, new Date(at.at))).toThrow(/提醒时间/);
    expect(() => store.create(input, new Date("2026-11-10T00:05:00.001Z"))).toThrow(/提醒时间/);
    expect(store.list()).toEqual({ reminders: [] });
  });
});

test("list paginates by next time and key, including ties across a page boundary", async () => {
  await withReminderStore(unexpectedDelivery, ({ store }) => {
    const reminderTimes = ["2026-11-10T00:10:00.000Z", at.at];
    const reminders = Array.from({ length: 22 }, (_, index) => store.create(
      reminderInput({ kind: "at", at: reminderTimes[index % 2]! }, { label: `Reminder ${index}` }), now,
    ));
    const [cancelled] = reminders.splice(0, 1);
    expect(store.cancel({ key: cancelled!.key })).toEqual({ cancelled: true });
    const expectedKeys = reminders
      .sort((a, b) => a.nextAt!.localeCompare(b.nextAt!) || a.key.localeCompare(b.key))
      .map(row => row.key);

    const first = store.list(true);
    expect(first.reminders.map(row => row.key)).toEqual(expectedKeys.slice(0, 20));
    expect(first.nextOffset).toBe(20);
    const last = store.list(true, undefined, first.nextOffset);
    expect(last.reminders.map(row => row.key)).toEqual(expectedKeys.slice(20));
    expect(last).not.toHaveProperty("nextOffset");
    expect(store.list(true, 100, expectedKeys.length)).toEqual({ reminders: [] });
    expect(store.list().reminders.map(row => row.key)).toEqual(expectedKeys);
    expect(store.list(false, 1)).toEqual({ reminders: [first.reminders[0]], nextOffset: 1 });
  });
});

test("[REMIND-008] a failed delivery releases the queue and later ticks finish the tail in bounded batches", async () => {
  const attempts: string[] = [];
  const due = new Date(at.at);
  await withReminderStore(async ({ key, title }) => {
    attempts.push(title);
    if (title === "Failed head") throw new Error("fixture delivery outcome is unknown");
    return { id: key, status: "queued", duplicate: false };
  }, async ({ store }) => {
    const head = store.create(reminderInput({ kind: "at", at: "2026-11-10T00:04:59.000Z" }, { label: "Failed head" }), now);
    const rows = Array.from({ length: 102 }, (_, index) => store.create(reminderInput(at, { label: `Tail ${index}` }), now));
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(store.tick(due)).rejects.toThrow("fixture delivery outcome is unknown");
      expect(log.mock.calls).toEqual([[JSON.stringify({ component: "remind", event: "delivery_failed", reason: "notification_call_failed" })]]);
    } finally { log.mockRestore(); }
    expect(attempts).toEqual(["Failed head"]);
    await store.tick(due);
    expect(attempts).toHaveLength(101);
    await store.tick(due);
    expect(attempts).toHaveLength(103);
    expect(new Set(attempts).size).toBe(103);
    await store.tick(due);
    expect(attempts).toHaveLength(103);
    expect(store.list(true)).toEqual({ reminders: [] });
    const publicRows = store.list().reminders;
    expect(publicRows.find(row => row.key === head.key)).toMatchObject({ status: "unknown" });
    const finished = publicRows.filter(row => row.status === "finished");
    expect(finished.map(row => row.key).sort()).toEqual(rows.map(row => row.key).sort());
  });
}, 30_000);

test("list and cancel reject invalid arguments without changing a reminder", async () => {
  await withReminderStore(unexpectedDelivery, ({ store }) => {
    const created = store.create(reminderInput(at), now);
    for (const limit of [0, 101, 1.5]) expect(() => store.list(false, limit)).toThrow(ZodError);
    for (const offset of [-1, 0.5]) expect(() => store.list(true, 1, offset)).toThrow(ZodError);
    for (const args of [{}, { key: "" }, { key: "x".repeat(101) }, { key: created.key, unexpected: true }]) {
      expect(() => store.cancel(args)).toThrow(ZodError);
    }
    expect(store.cancel({ key: "missing" })).toEqual({ cancelled: false });
    expect(store.list(true).reminders).toEqual([expect.objectContaining(created)]);
  });
});

test("generated repeated ticks within one store dispatch each occurrence key exactly once", async () => {
  const minutes = fc.integer({ min: 5, max: 10080 });
  const duplicatesPerOccurrence = fc.array(fc.integer({ min: 2, max: 5 }), { minLength: 1, maxLength: 4 });
  await fc.assert(fc.asyncProperty(minutes, duplicatesPerOccurrence, async (interval, duplicateCounts) => {
    const received: string[] = [];
    await withReminderStore(async ({ key }) => {
      received.push(key);
      return { id: key, status: "queued", duplicate: false };
    }, async ({ store }) => {
      const input = reminderInput({ ...every, minutes: interval });
      const { key } = store.create(input, now);
      const expectedKeys: string[] = [];
      const intervalMs = interval * 60_000;
      for (const [index, duplicateCount] of duplicateCounts.entries()) {
        const due = new Date(now.getTime() + (index + 1) * intervalMs);
        expect(store.list(true).reminders).toEqual([expect.objectContaining({ key, nextAt: due.toISOString() })]);
        await store.tick(new Date(due.getTime() - 1));
        expect(received).toEqual(expectedKeys);
        await Promise.all(Array.from({ length: duplicateCount }, () => store.tick(due)));
        await store.tick(due);
        expectedKeys.push(`${key}:${due.toISOString()}`);
        expect(received).toEqual(expectedKeys);
      }
      const nextAt = new Date(now.getTime() + (duplicateCounts.length + 1) * intervalMs).toISOString();
      expect(store.create(input, now)).toEqual({ key, status: "active", nextAt });
    });
  }), { numRuns: 30 });
});
