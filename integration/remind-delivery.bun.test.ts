import { expect, test } from "bun:test";
import { reminderInput, withReminderStore } from "../reminders.test";

const now = new Date("2026-11-10T00:00:00Z");
const due = new Date("2026-11-10T00:05:00Z");
const at = { kind: "at", at: due.toISOString() } as const;
const every = { kind: "every", minutes: 5 } as const;

function receipt(key: string) {
  return { id: `notification:${key}`, status: "sent", duplicate: false };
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

test("[REMIND-005] a tick 1 ms late still delivers at the inclusive cutoff without drifting the schedule", async () => {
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
    expect(received).toEqual([`${expired.key}:${expiredAt}`, `${repeat.key}:${at.at}`]);
    expect(store.list().reminders).toEqual([
      expect.objectContaining({ key: expired.key, status: "finished", nextAt: null }),
      expect.objectContaining({ key: repeat.key, status: "active", nextAt: until }),
    ]);
    await store.tick(new Date(Date.parse(until) + 1));
    await store.tick(new Date("2026-11-10T00:15:00Z"));
    expect(received).toEqual([`${expired.key}:${expiredAt}`, `${repeat.key}:${at.at}`, `${repeat.key}:${until}`]);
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
    const { key } = fixture.store.create(input, now, "original-call");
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
    const fresh = fixture.store.create(input, now, "new-call");
    expect(fresh.key).not.toBe(key);
    expect(fixture.store.create(input, now, "original-call")).toEqual({ key, status: "cancelled", nextAt: null });
    expect(fixture.store.create(input, now)).toEqual(fresh);
    expect(fixture.store.list(true).reminders).toMatchObject([{ key: fresh.key, status: "active" }]);
    expect(received).toEqual([`${key}:${at.at}`]);
  });
});

test.each(["2026-11-10T00:18:00.000Z", "2026-11-10T00:17:59.999Z"])("[REMIND-007] lost reply remains unknown through cutoff %s", async until => {
  const received: string[] = [];
  await withReminderStore(async ({ key }) => {
    received.push(key);
    if (received.length === 1) throw new Error("Reply lost after receipt");
    return receipt(key);
  }, async fixture => {
    const { key } = fixture.store.create(reminderInput(every, { until }), now);
    await fixture.store.tick(due);
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);
    await fixture.reopen();
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);

    await fixture.store.tick(new Date("2026-11-10T00:13:00Z"));
    expect(received).toEqual([`${key}:${at.at}`]);
    await fixture.store.tick(new Date("2026-11-10T00:18:00Z"));
    expect(received).toEqual([`${key}:${at.at}`]);
    expect(fixture.store.list().reminders).toMatchObject([{ key, status: "unknown", nextAt: at.at }]);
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
    await fixture.store.tick(due);
    await fixture.reopen();
    await fixture.store.tick(new Date("2026-11-10T00:20:00Z"));
    expect(fixture.store.create(input, due)).toEqual({ key, status: "unknown", nextAt: at.at });
    expect(fixture.store.list(true)).toEqual({ reminders: [] });
    expect(fixture.store.list().reminders).toEqual([expect.objectContaining({ key, status: "unknown", nextAt: at.at })]);
    expect(received).toEqual([`${key}:${at.at}`]);
  });
});
