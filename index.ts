import { on, onDisconnect, chrona, ModelError } from "chrona";
import { storage } from "chrona/storage";
import { PAGE } from "./page";
import { Reminders } from "./reminders";

const reminders = new Reminders(storage.resource("reminders", "sqlite")(), args => chrona.call({ moduleId: chrona.dependencies["notify"]!, tool: "send" }, args));
on("register", async () => {
  const target = { moduleId: chrona.dependencies["web"]!, tool: "page-set" };
  await chrona.call(target, PAGE);
  await chrona.call(target, { ...PAGE, id: "sidebar", surface: "inline", match: { slot: "workspace.sidebar" } });
  return {};
});
on("tool", async event => {
  if (!event.caller) throw new ModelError("forbidden", "Missing actual caller");
  if (event.id === "create") return { result: reminders.create(event.args, new Date(event.now)) };
  if (event.id === "list") return { result: reminders.list(event.args.upcoming === true, event.args.limit as number | undefined, event.args.offset as number | undefined) };
  if (event.id === "cancel") return { result: reminders.cancel(event.args) };
  throw new ModelError("invalid", `Unknown tool ${event.id}`);
});
const timer = setInterval(() => { void reminders.tick(new Date()).catch(() => {}); }, 1000);
onDisconnect(async () => { clearInterval(timer); await reminders.close(); });
