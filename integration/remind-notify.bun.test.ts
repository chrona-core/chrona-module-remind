import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { notifyDeliveryFixture } from "../../chrona-module-notify/integration/notify-delivery.fixture";
import { Reminders } from "../reminders";
import { reminderInput } from "../reminders.test";

const caller = { kind: "module", module: "remind", moduleId: "remind-id", hash: "h" } as const;
const before = new Date("2026-11-10T15:59:00Z"), due = new Date("2026-11-10T16:00:00.001Z");
const at = "2026-11-10T16:00:00.000Z";
const once = { kind: "at", at } as const;

test("[REMIND-005][REMIND-010] full text reaches the selected local channel once; admission alone is not delivery", async () => {
  const f = await notifyDeliveryFixture(before);
  const reminders = new Reminders(new Database(":memory:"), async args => f.notify.handle("send", args, caller, due),
    async args => f.notify.receiptStatus(args, caller));
  try {
    const inputs = [4000, 4001, 50, 10000, 10001, 1, 2].map(length => reminderInput(once, {
      until: at, text: "字".repeat(length), label: `  ${length}-${"长".repeat(201)}  `,
    }));
    const created = inputs.map(input => reminders.create(input, before));
    await reminders.tick(due);
    expect(f.received).toHaveLength(0);
    expect(reminders.list().reminders.map(r => r.status)).toEqual(inputs.map(() => "queued"));
    for (const [i, { key }] of created.entries()) {
      const row = f.store.byKey(`module:remind-id:${key}:${at}`)!;
      expect(row).toMatchObject({ status: "queued", title: inputs[i]!.label, body: inputs[i]!.text });
      expect(f.notify.receiptStatus({ key: `${key}:${at}` }, { ...caller, moduleId: "other" }).status).toBe("missing");
    }
    await f.notify.tick(due);
    await reminders.tick(due);
    await f.notify.tick(due);
    expect(f.received).toHaveLength(inputs.length);
    for (const input of inputs) expect(f.received).toContainEqual(expect.objectContaining({ title: input.label, body: input.text }));
    expect(reminders.list().reminders.every(row => row.status === "finished")).toBe(true);
  } finally { await reminders.close(); await f.close(); }
});

test("[REMIND-007][NOTIFY-011] lost replies reconcile the original occurrence and late transport receipt, without another send", async () => {
  const f = await notifyDeliveryFixture(before);
  let sends = 0;
  const reminders = new Reminders(new Database(":memory:"), async args => {
    sends++;
    f.notify.handle("send", args, caller, due);
    throw Error("reply lost");
  }, async args => f.notify.receiptStatus(args, caller));
  try {
    const { key } = reminders.create(reminderInput({ kind: "every", minutes: 1 }, { until: at }), before);
    const original = `module:remind-id:${key}:${at}`;
    f.held.add(original);
    await reminders.tick(due);
    expect(reminders.list().reminders).toMatchObject([{ status: "unknown", nextAt: at }]);
    await f.notify.tick(due);
    await reminders.tick(due);
    const id = f.store.byKey(original)!.id;
    expect(reminders.list().reminders).toMatchObject([{ status: "queued", deliveries: [{ at, id, status: "queued" }] }]);
    f.restart();
    const later = new Date(due.getTime() + 60_000);
    await f.notify.tick(later);
    await reminders.tick(later);
    expect(reminders.list().reminders).toMatchObject([{ status: "unknown", deliveries: [{ at, id, status: "unknown" }] }]);
    f.notify.result(f.receipts.get(original)!, later);
    await reminders.tick(later);
    expect(reminders.list().reminders).toMatchObject([{ status: "finished", nextAt: null }]);
    expect(sends).toBe(1);
    expect(f.received).toHaveLength(1);
  } finally { await reminders.close(); await f.close(); }
});

test("[REMIND-010][NOTIFY-022] a folded reminder follows its digest rejection and explicit retry by the original member ID", async () => {
  const f = await notifyDeliveryFixture(before);
  const reminders = new Reminders(new Database(":memory:"), async args => f.notify.handle("send", args, caller, due),
    async args => f.notify.receiptStatus(args, caller));
  const digestTime = new Date("2026-11-10T16:01:00Z"), digestKey = "digest:2026-11-10";
  try {
    f.store.applySettings({ dailyCap: 0, timezone: "UTC", quietHours: null, digestAt: "16:01" });
    const { key } = reminders.create(reminderInput(once), before);
    await reminders.tick(due);
    const id = f.store.byKey(`module:remind-id:${key}:${at}`)!.id;
    expect(reminders.list().reminders).toMatchObject([{ status: "folded", deliveries: [{ id, at, status: "folded" }] }]);
    f.held.add(digestKey);
    await f.notify.tick(digestTime);
    const digest = f.store.byKey(digestKey)!;
    expect(f.store.byId(id)?.digest_id).toBe(digest.id);
    f.notify.result({ ...f.receipts.get(digestKey)!, output: { outcome: "rejected", retryable: true, error: "other members' content" } }, digestTime);
    await reminders.tick(digestTime);
    expect(reminders.list().reminders).toMatchObject([{ status: "failed", deliveries: [{ id, at, status: "failed", reason: "Digest delivery: failed" }] }]);
    await f.notify.tick(digestTime);
    expect(f.received).toHaveLength(1);
    f.held.delete(digestKey);
    f.notify.handle("retry", { id: digest.id }, { kind: "owner", via: null }, digestTime);
    await reminders.tick(digestTime);
    expect(reminders.list().reminders).toMatchObject([{ status: "folded", deliveries: [{ id }] }]);
    await f.notify.tick(digestTime);
    await reminders.tick(digestTime);
    expect(reminders.list().reminders).toMatchObject([{ status: "finished", nextAt: null }]);
    expect(f.received.map(item => item.key)).toEqual([digestKey, digestKey]);
  } finally { await reminders.close(); await f.close(); }
});

test("[REMIND-008][REMIND-010] rejection, missing dependency, failure and folding are distinct; old journal survives", async () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE deliveries (note TEXT); INSERT INTO deliveries VALUES ('legacy')");
  const replies = { invalid: { error: "invalid" }, unavailable: { error: "unavailable" },
    failed: { id: "failure", status: "failed", duplicate: true }, folded: { id: "digest", status: "folded", duplicate: false } };
  let sends = 0;
  const reminders = new Reminders(db, async ({ title }) => { sends++; return replies[title as keyof typeof replies]; });
  try {
    for (const label of Object.keys(replies)) reminders.create(reminderInput({ kind: "every", minutes: 1 }, { label, until: at }), before);
    await reminders.tick(due);
    await reminders.tick(due);
    expect(sends).toBe(4);
    const rows = reminders.list().reminders;
    for (const reason of ["invalid", "unavailable"]) expect(rows.find(r => r.label === reason)).toMatchObject({ status: "not_accepted", deliveries: [{ at, reason }] });
    expect(rows.find(r => r.label === "failed")).toMatchObject({ status: "failed", nextAt: at });
    expect(rows.find(r => r.label === "folded")).toMatchObject({ status: "folded", nextAt: null });
    expect(db.query("SELECT * FROM deliveries").all()).toEqual([{ note: "legacy" }]);
  } finally { await reminders.close(); }
});
