import { strict as assert } from "node:assert";
type Page = { id: string; title: string; tools: string[] };
import { runOfflineChecks } from "./reminders.test";
// @ts-expect-error Chrona supplies the test kernel at runtime.
import { startModule } from "chrona/testing";

await runOfflineChecks();
const pages = new Map<string, Page>();
let first = true;
const module = await startModule("index.ts", { stubs: { "web.page-set": (args: Page) => {
  if (first) { first = false; throw new Error("Web unavailable"); }
  pages.set(args.id, args);
  return { id: args.id };
} } });
const now = new Date().toISOString();
const caller = { kind: "owner" };
async function tool(id: string, args: Record<string, unknown>) {
  const reply = await module.send({ trigger: { kind: "tool", id, firedAt: now, args, caller }, now, params: {} });
  assert.equal(reply.error, undefined); return reply.result.result;
}
try {
  const activate = () => module.send({ trigger: { kind: "register", id: "register", firedAt: now }, now, params: {} });
  assert.equal((await activate()).error, "Web unavailable");
  assert.deepEqual(await tool("list", {}), { reminders: [] });
  assert.equal((await activate()).error, undefined);
  assert.equal((await activate()).error, undefined);
  assert.deepEqual([...pages.keys()], ["main"], "[REMIND-009] re-registration only publishes the standalone page");
  assert.deepEqual(pages.get("main")?.tools, ["list"]);
  assert.equal(pages.get("main")?.title, "Reminders");
  const args = { rule: { kind: "every", minutes: 5 }, text: "喝水", label: "喝水", timezone: "UTC" };
  const created = await tool("create", args);
  assert.deepEqual(await tool("create", args), created);
  const invalid = await module.send({ trigger: { kind: "tool", id: "create", firedAt: now,
    args: { ...args, rule: JSON.stringify(args.rule) }, caller }, now, params: {} });
  const [issue] = JSON.parse(invalid.error);
  assert.equal(issue.code, "invalid_type");
  assert.equal(issue.expected, "object");
  assert.deepEqual(issue.path, ["rule"]);
  assert.equal((await tool("list", {})).reminders.length, 1);
  assert.deepEqual(await tool("cancel", { key: created.key }), { cancelled: true });
  assert.equal(module.calls.some((call: { params: { target: string } }) => targetName(call.params.target).startsWith("schedules.")), false);
} finally { await module.stop(); }

function targetName(raw: unknown): string {
  if (typeof raw === "string") return raw;
  const target = raw as { moduleId: string; tool: string };
  const names: Record<string, string> = {};
  return `${names[target.moduleId] ?? target.moduleId.replace(/-id$/, "")}.${target.tool}`;
}
