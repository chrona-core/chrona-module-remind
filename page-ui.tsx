import {
  Alert, Badge, Button, FilterBar, Select, ItemRow, PageHeader, PageShell, SectionPanel, StatusBanner, Time,
  defineChronaPage, useLocale, useModuleHost, useModuleQuery,
} from "@chrona/web-ui";

import { useState } from "react";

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
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase();
  const items = (query.data?.reminders ?? []).filter(item => (filter === "all" || item.status === filter)
    && (!term || [item.label, item.text].some(value => value?.toLocaleLowerCase().includes(term))));

  const sidebar = useModuleHost().id === "sidebar";
  return <PageShell width={sidebar ? "full" : "standard"}>
    <PageHeader
      level={sidebar ? 2 : 1}
      sticky={!sidebar}
      filters={!sidebar && <FilterBar searchLabel={t("搜索提醒", "Search reminders")} searchPlaceholder={t("标题或内容", "Title or text")}
        searchValue={search} onSearchChange={setSearch}
        onReset={term || filter !== "all" ? () => { setSearch(""); setFilter("all"); } : undefined}>
        <Select label={t("状态", "Status")} hideLabel value={filter} onChange={setFilter} options={[
          { value: "all", label: t("全部状态", "All statuses") },
          ...Object.entries(status).map(([value, [cn, en]]) => ({ value, label: t(cn, en) })),
        ]} />
      </FilterBar>}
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
        <span>{term || filter !== "all" ? t("没有匹配的提醒。", "No matching reminders.") : t("还没有提醒。你可以在对话中告诉 Chrona 提醒的时间和内容。", "No reminders yet. In Chat, tell Chrona what to remind you about and when.")}</span>
      </div>}
    </SectionPanel>}
  </PageShell>;
});
