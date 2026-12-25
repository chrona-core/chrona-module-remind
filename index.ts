import { on, onDisconnect, chrona, ModelError } from "chrona";
import { storage } from "chrona/storage";
import { Reminders } from "./reminders";

const reminders = new Reminders(storage.resource("reminders", "sqlite")(), args => chrona.call({ moduleId: chrona.dependencies["notify"]!, tool: "send" }, args));
on("tool", async event => {
  if (!event.caller) throw new ModelError("forbidden", "Missing actual caller");
  if (event.id === "create") return { result: reminders.create(event.args, new Date(event.now)) };
  if (event.id === "list") return { result: reminders.list(event.args.upcoming === true, event.args.limit as number | undefined, event.args.offset as number | undefined) };
  if (event.id === "cancel") return { result: reminders.cancel(event.args) };
  throw new ModelError("invalid", `Unknown tool ${event.id}`);
});
const timer = setInterval(() => { void reminders.tick(new Date()); }, 1000);
onDisconnect(async () => { clearInterval(timer); await reminders.close(); });
