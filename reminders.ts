import type { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { nextOccurrence, scheduleRuleSchema } from "./rules";

const parseRule = (value: string) => scheduleRuleSchema.parse(JSON.parse(value));
const notification = z.object({ id: z.string().min(1), status: z.enum(["queued", "folded", "sent", "failed", "uncertain", "suppressed"]) });
const receipt = notification.extend({ duplicate: z.boolean() }).strict();
const rejected = z.object({ error: z.enum(["invalid", "unavailable", "forbidden", "not_found", "cycle"]) });
const content = z.string().refine(value => !!value.trim());
const inputSchema = z.object({
  rule: scheduleRuleSchema, text: content, label: content,
  until: z.string().datetime({ offset: true }).optional(), timezone: z.string().min(1).optional(),
}).strict();
const rowSchema = z.object({ key: z.string(), label: z.string(), text: z.string(), rule: z.string().transform(parseRule), timezone: z.string(), untilAt: z.string().nullable(), nextAt: z.string().nullable(), status: z.enum(["active", "cancelled", "finished", "unknown", "queued", "folded", "failed", "not_accepted", "suppressed"]) });
type Reminder = z.infer<typeof rowSchema>;
type Send = (args: { key: string; level: "now"; title: string; body: string }) => Promise<unknown>;
type Check = (args: { key: string; id?: string }) => Promise<unknown>;
type Delivery = { reminder: string; at: string; id: string | null; status: string; reason: string | null };

/** Schedule and occurrence receipts are independent: a queued notice is not a delivery. */
export class Reminders {
  private tail: Promise<void> = Promise.resolve();
  constructor(private readonly db: Database, private readonly send: Send, private readonly check?: Check) {
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS reminders (key TEXT PRIMARY KEY, label TEXT NOT NULL, text TEXT NOT NULL, rule TEXT NOT NULL, timezone TEXT NOT NULL, untilAt TEXT, nextAt TEXT, status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS creations (request TEXT PRIMARY KEY, reminder TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS occurrences (reminder TEXT NOT NULL, at TEXT NOT NULL, id TEXT, status TEXT NOT NULL, reason TEXT, PRIMARY KEY(reminder, at));
      INSERT OR IGNORE INTO occurrences(reminder, at, status) SELECT key, nextAt, 'unknown' FROM reminders WHERE status = 'unknown' AND nextAt IS NOT NULL;`);
  }
  create(raw: unknown, now: Date, request?: string) {
    const input = inputSchema.parse(raw), timezone = input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const base = `r-${createHash("sha256").update(JSON.stringify([input.rule, input.text, input.label, input.until ?? null, timezone])).digest("hex").slice(0, 24)}`;
    return this.db.transaction(() => {
      // A routed retry refers to its original generation even after cancellation and recreation.
      const replay = request && this.db.query("SELECT r.* FROM reminders r JOIN creations c ON r.key = c.reminder WHERE c.request = ?").get(request);
      const existing = replay || this.db.query("SELECT * FROM reminders WHERE key = ? OR key GLOB ? ORDER BY rowid DESC LIMIT 1").get(base, `${base}:*`);
      const row = existing ? rowSchema.parse(existing) : null;
      let result;
      if (row && (replay || row.status !== "cancelled")) {
        result = { key: row.key, nextAt: row.nextAt, status: row.status };
      } else {
        const next = nextOccurrence(input.rule, now, timezone);
        if (!next || !Number.isFinite(next.getTime()) || (input.until && Date.parse(input.until) < next.getTime())) throw new Error("invalid: 提醒时间必须在将来且不晚于截止时间");
        const key = row ? `${base}:${randomUUID()}` : base;
        this.db.query("INSERT INTO reminders VALUES (?, ?, ?, ?, ?, ?, ?, 'active')").run(key, input.label, input.text, JSON.stringify(input.rule), timezone, input.until ?? null, next.toISOString());
        result = { key, nextAt: next.toISOString(), status: "active" };
      }
      if (request && !replay) this.db.query("INSERT INTO creations VALUES (?, ?)").run(request, result.key);
      return result;
    }).immediate();
  }
  list(upcoming = false, limit?: number, offset = 0) {
    const page = z.object({ limit: z.int().positive().optional(), offset: z.int().nonnegative() }).parse({ limit, offset });
    const filter = upcoming ? "status = 'active' AND nextAt IS NOT NULL" : "status != 'cancelled'";
    const rows = this.db.query(`SELECT * FROM reminders WHERE ${filter} ORDER BY nextAt, key LIMIT ? OFFSET ?`)
      .all(page.limit === undefined ? -1 : page.limit + 1, page.offset);
    const hasMore = page.limit !== undefined && rows.length > page.limit;
    if (hasMore) rows.pop();
    return { reminders: rows.map(raw => {
      const row = rowSchema.parse(raw);
      const deliveries = this.db.query<Omit<Delivery, "reminder">, [string]>("SELECT at, id, status, reason FROM occurrences WHERE reminder = ? ORDER BY at").all(row.key);
      return { key: row.key, label: row.label, text: row.text, rule: row.rule, status: row.status, nextAt: row.nextAt, ...(deliveries.length && { deliveries }) };
    }), ...(hasMore ? { nextOffset: page.offset + rows.length } : {}) };
  }
  cancel(raw: unknown) {
    const { key } = z.object({ key: z.string().min(1) }).strict().parse(raw);
    return { cancelled: this.db.query("UPDATE reminders SET status = 'cancelled', nextAt = NULL WHERE key = ? AND status != 'cancelled'").run(key).changes > 0 };
  }
  private settle(row: Reminder, delivery: Delivery) {
    const { at, id, status, reason } = delivery;
    this.db.transaction(() => {
      if (status === "sent") {
        // Notify owns delivery history. Keep only outstanding occurrence state here.
        this.db.query("DELETE FROM occurrences WHERE reminder = ? AND at = ?").run(row.key, at);
      } else {
        this.db.query("UPDATE occurrences SET id = ?, status = ?, reason = ? WHERE reminder = ? AND at = ?").run(id, status, reason, row.key, at);
      }
      if (row.nextAt === at) {
        const accepted = status === "sent" || status === "queued" || status === "folded";
        const next = accepted && nextOccurrence(row.rule, new Date(at), row.timezone);
        const nextAt = next && Number.isFinite(next.getTime()) && (!row.untilAt || next.getTime() <= Date.parse(row.untilAt)) ? next.toISOString() : null;
        this.db.query("UPDATE reminders SET status = ?, nextAt = ? WHERE key = ? AND nextAt = ? AND status != 'cancelled'")
          .run(nextAt ? "active" : status === "sent" ? "finished" : status, accepted ? nextAt : at, row.key, at);
      }
      // Earlier occurrences may settle out of order after the schedule ended.
      this.db.query(`UPDATE reminders SET status = coalesce((SELECT status FROM occurrences WHERE reminder = ? ORDER BY at LIMIT 1), 'finished')
        WHERE key = ? AND nextAt IS NULL AND status != 'cancelled'`).run(row.key, row.key);
    })();
  }
  private async reconcile() {
    if (!this.check) return;
    const pending = this.db.query<Delivery, []>(`SELECT o.* FROM occurrences o JOIN reminders r ON o.reminder = r.key
      WHERE r.status != 'cancelled' AND o.status IN ('unknown','queued','folded','failed') ORDER BY at`).all();
    for (const item of pending) {
      const key = `${item.reminder}:${item.at}`;
      let reply;
      try { reply = await this.check(item.id ? { key, id: item.id } : { key }); }
      catch { continue; } // A failed lookup is not evidence of rejection or delivery.
      const result = notification.extend({ lastError: z.string().nullable().optional() }).safeParse(reply);
      if (!result.success || item.id && item.id !== result.data.id) continue;
      const { id, status } = result.data;
      const current = status === "uncertain" ? "unknown" : status;
      const reason = result.data.lastError ?? null;
      if (item.id === id && item.status === current && item.reason === reason) continue;
      const row = rowSchema.parse(this.db.query("SELECT * FROM reminders WHERE key = ?").get(item.reminder));
      this.settle(row, { ...item, id, status: current, reason });
    }
  }
  private async dispatch(row: Reminder) {
    const at = row.nextAt!, key = `${row.key}:${at}`;
    const claimed = this.db.transaction(() => {
      if (!this.db.query("UPDATE reminders SET status = 'unknown' WHERE key = ? AND status = 'active' AND nextAt = ?").run(row.key, at).changes) return false;
      this.db.query("INSERT INTO occurrences(reminder, at, status) VALUES (?, ?, 'unknown')").run(row.key, at);
      return true;
    })();
    if (!claimed) return;
    const delivery: Delivery = { reminder: row.key, at, id: null, status: "unknown", reason: null };
    try {
      const reply = await this.send({ key, level: "now", title: row.label, body: row.text });
      const error = rejected.safeParse(reply), result = receipt.safeParse(reply);
      if (error.success) {
        delivery.status = "not_accepted";
        delivery.reason = error.data.error;
      } else if (result.success) {
        delivery.id = result.data.id;
        delivery.status = result.data.status === "uncertain" ? "unknown" : result.data.status;
      } else delivery.reason = "notification_receipt_invalid";
    } catch { delivery.reason = "notification_call_failed"; }
    if (delivery.reason) console.error(JSON.stringify({ component: "remind", event: "delivery_failed", key, reason: delivery.reason }));
    this.settle(row, delivery);
  }
  tick(now: Date) {
    const work = this.tail.then(async () => {
      await this.reconcile();
      const due = this.db.query("SELECT * FROM reminders WHERE status = 'active' AND nextAt <= ? ORDER BY nextAt, key").all(now.toISOString());
      for (const raw of due) {
        const row = rowSchema.parse(raw);
        if (row.untilAt && Date.parse(row.nextAt!) > Date.parse(row.untilAt)) {
          this.db.query("UPDATE reminders SET status = 'finished', nextAt = NULL WHERE key = ? AND status = 'active'").run(row.key);
        } else await this.dispatch(row);
      }
    });
    this.tail = work.catch(() => { console.error(JSON.stringify({ component: "remind", event: "tick_failed" })); });
    return work;
  }
  async close() { await this.tail; this.db.close(); }
}
