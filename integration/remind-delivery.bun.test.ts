import { expect, test } from "bun:test";
import { ZodError } from "zod";
import { reminderInput, withReminderStore } from "../reminders.test";

const now = new Date("2026-11-10T00:00:00Z");
const due = new Date("2026-11-10T00:05:00Z");
const at = { kind: "at", at: due.toISOString() } as const;
const every = { kind: "every", minutes: 5 } as const;

function receipt(key: string) {
  return { id: `notification:${key}`, status: "queued", duplicate: false };
}

test("the one-shot dispatch at the deadline stays finished across restart", async () => {
  const received: unknown[] = [];
  await withReminderStore(async args => {
    received.push(args);
    return receipt(args.key);
  }, async fixture => {
    const input = reminderInput(at, { until: at.at });
    const { key } = fixture.store.create(input, now);
    await fixture.store.tick(new Date(due.getTime() - 1));
    expect(received).toEqual([]);
    await fixture.store.tick(due);
    await fixture.reopen();
    await fixture.store.tick(due);
    expect(fixture.store.create(input, due)).toEqual({ key, status: "finished", nextAt: null });
    expect(fixture.store.list(true)).toEqual({ reminders: [] });
    expect(received).toEqual([{ key: `${key}:${at.at}`, level: "now", title: input.label, body: input.text }]);
  });
});

test("an occurrence past its deadline is skipped and a recurring occurrence at the deadline is sent", async () => {
  const received: string[] = [];
  await withReminderStore(async ({ key }) => {
    received.push(key);
    return receipt(key);
  }, async ({ store }) => {
    const expiredAt = "2026-11-10T00:04:59.999Z";
    const expired = store.create(reminderInput({ kind: "at", at: expiredAt }, { until: expiredAt }), now);
    const until = "2026-11-10T00:10:00.000Z";
    const repeat = store.create(reminderInput(every, { until }), now);
    await store.tick(due);
    expect(received).toEqual([`${repeat.key}:${at.at}`]);
    expect(store.list().reminders).toEqual([
      expect.objectContaining({ key: expired.key, status: "finished", nextAt: null }),
      expect.objectContaining({ key: repeat.key, status: "active", nextAt: until }),
    ]);
    await store.tick(new Date(until));
    await store.tick(new Date("2026-11-10T00:15:00Z"));
    expect(received).toEqual([`${repeat.key}:${at.at}`, `${repeat.key}:${until}`]);
    expect(store.list().reminders).toHaveLength(2);
    expect(store.list().reminders).toContainEqual(expect.objectContaining({ key: repeat.key, status: "finished", nextAt: null }));
    expect(store.list(true)).toEqual({ reminders: [] });
  });
});

test("cancel stays authoritative after a late receipt and restart", async () => {
  const received: string[] = [];
  const sendStarted = Promise.withResolvers<void>();
  const releaseReceipt = Promise.withResolvers<void>();
  await withReminderStore(async ({ key }) => {
    received.push(key);
    sendStarted.resolve();
    await releaseReceipt.promise;
    return receipt(key);
  }, async fixture => {
    const pending = fixture.store.create(reminderInput(at), now);
    expect(fixture.store.cancel({ key: pending.key })).toEqual({ cancelled: true });
    const input = reminderInput(every);
    const { key } = fixture.store.create(input, now);
    const tick = fixture.store.tick(due);
    try {
      await Promise.race([
        sendStarted.promise,
        tick.then(() => { throw new Error("Tick finished without reaching the receiver"); }),
      ]);
      expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);
      expect(fixture.store.list(true)).toEqual({ reminders: [] });
      expect(fixture.store.cancel({ key })).toEqual({ cancelled: true });
      expect(fixture.store.cancel({ key })).toEqual({ cancelled: false });
    } finally {
      releaseReceipt.resolve();
      await tick;
    }
    await fixture.reopen();
    await fixture.store.tick(new Date("2026-11-10T00:20:00Z"));
    expect(fixture.store.list()).toEqual({ reminders: [] });
    expect(fixture.store.create(input, now)).toEqual({ key, status: "cancelled", nextAt: null });
    expect(received).toEqual([`${key}:${at.at}`]);
  });
});

test.each([
  ["resumes at the next occurrence", "2026-11-10T00:18:00.000Z", "2026-11-10T00:18:00.000Z"],
  ["finishes when no occurrence fits before the deadline", "2026-11-10T00:17:59.999Z", null],
] as const)("a recurring reminder with a lost reply %s", async (_name, until, nextAt) => {
  const received: string[] = [];
  await withReminderStore(async ({ key }) => {
    received.push(key);
    if (received.length === 1) throw new Error("Reply lost after receipt");
    return receipt(key);
  }, async fixture => {
    const { key } = fixture.store.create(reminderInput(every, { until }), now);
    await expect(fixture.store.tick(due)).rejects.toThrow("Reply lost after receipt");
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);
    await fixture.reopen();
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);

    await fixture.store.tick(new Date("2026-11-10T00:13:00Z"));
    expect(received).toEqual([`${key}:${at.at}`]);
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: nextAt ? "active" : "finished", nextAt })]);
    await fixture.store.tick(new Date("2026-11-10T00:18:00Z"));
    const expectedKeys = nextAt ? [`${key}:${at.at}`, `${key}:${nextAt}`] : [`${key}:${at.at}`];
    expect(received).toEqual(expectedKeys);
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "finished", nextAt: null })]);
  });
});

test("a malformed receipt leaves a one-shot unknown without replay after restart", async () => {
  const received: string[] = [];
  await withReminderStore(async ({ key }) => {
    received.push(key);
    return { ...receipt(key), duplicate: "false" };
  }, async fixture => {
    const input = reminderInput(at);
    const { key } = fixture.store.create(input, now);
    await expect(fixture.store.tick(due)).rejects.toThrow(ZodError);
    await fixture.reopen();
    await fixture.store.tick(new Date("2026-11-10T00:20:00Z"));
    expect(fixture.store.create(input, due)).toEqual({ key, status: "unknown", nextAt: at.at });
    expect(fixture.store.list(true)).toEqual({ reminders: [] });
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);
    expect(received).toEqual([`${key}:${at.at}`]);
  });
});
