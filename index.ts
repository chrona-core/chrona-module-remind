import { on, onDisconnect, chrona, ModelError } from "chrona";
import { storage } from "chrona/storage";
import { Reminders } from "./reminders";

const reminders = new Reminders(storage.resource("reminders", "sqlite")(), async args => {
  const moduleId = chrona.dependencies.notify;
  if (!moduleId) return { error: "unavailable" };
  try { return await chrona.call({ moduleId, tool: "send" }, args); }
  catch (error) {
    if (error instanceof ModelError && ["forbidden", "invalid", "not_found", "cycle", "unavailable"].includes(error.code)) return { error: error.code };
    throw error;
  }
}, async args => {
  const moduleId = chrona.dependencies.notify;
  return moduleId ? chrona.call({ moduleId, tool: "receipt-status" }, args) : undefined;
});
on("tool", async event => {
  if (!event.caller) throw new ModelError("forbidden", "Missing actual caller");
  if (event.id === "create") {
    // Kernel call IDs survive retries and are scoped independently of caller-chosen keys.
    return { result: reminders.create(event.args, new Date(event.now), event.call?.id) };
  }
  if (event.id === "list") return { result: reminders.list(event.args.upcoming === true, event.args.limit as number | undefined, event.args.offset as number | undefined) };
  if (event.id === "cancel") return { result: reminders.cancel(event.args) };
  throw new ModelError("invalid", `Unknown tool ${event.id}`);
});
const timer = setInterval(() => { void reminders.tick(new Date()); }, 1000);
onDisconnect(async () => { clearInterval(timer); await reminders.close(); });
