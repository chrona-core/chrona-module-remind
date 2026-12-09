import {
  Alert, Badge, Button, ItemRow, PageHeader, PageShell, SectionPanel, StatusBanner, Time,
  defineChronaPage, useLocale, useModuleQuery,
} from "@chrona/web-ui";

type Reminder = { key: string; label?: string; text: string; status: string; nextAt?: string };
const status = {
  active: ["等待提醒", "Scheduled", "info"],
  paused: ["已暂停", "Paused", "warning"],
  unknown: ["投递待核查", "Delivery needs review", "danger"],
  finished: ["已结束", "Finished", "neutral"],
} as const;

export default defineChronaPage(function RemindersPage() {
  const zh = useLocale() === "zh-CN";
  const t = (cn: string, en: string) => zh ? cn : en;
  const query = useModuleQuery<{ reminders: Reminder[] }>("list");
  const items = query.data?.reminders ?? [];

  return <PageShell width="standard">
    <PageHeader
      level={1}
      title={t("我的提醒", "My reminders")}
      actions={<Button size="sm" variant="outline" loading={query.isFetching} onClick={() => void query.refetch()}>
        {t("刷新", "Refresh")}
      </Button>}
    />
    {query.isError && <Alert>
      {t("读取提醒失败。", "Could not load reminders.")}{" "}
      <Button size="xs" onClick={() => void query.refetch()}>{t("重试", "Retry")}</Button>
    </Alert>}
    {query.isPending && <StatusBanner title={t("正在读取提醒…", "Loading reminders…")} />}
    {query.data && <SectionPanel title={t("提醒列表", "Reminders")} count={items.length} flush>
      {items.length ? <ul className="ui-item-list">
        {items.map(item => {
          const [cn, en, variant] = status[item.status as keyof typeof status] ?? [item.status, item.status, "neutral"];
          const details = [
            item.label && item.text !== item.label ? item.text : "",
            item.status === "unknown" ? t("请在通知记录中核查这次提醒。", "Check notification history for this occurrence.") : "",
          ].filter(Boolean).join(" · ");
          return <li key={item.key}>
            <ItemRow
              title={item.label || item.text}
              badge={<Badge variant={variant}>{zh ? cn : en}</Badge>}
              subtitle={details || undefined}
              meta={item.status !== "unknown" && item.nextAt ? <>{t("下次提醒 ", "Next ")}<Time value={item.nextAt} /></> : undefined}
            />
          </li>;
        })}
      </ul> : <div className="ui-bounded-footer">
        <span>{t("还没有提醒。你可以在对话中告诉 Chrona 提醒的时间和内容。", "No reminders yet. In Chat, tell Chrona what to remind you about and when.")}</span>
      </div>}
    </SectionPanel>}
  </PageShell>;
});
