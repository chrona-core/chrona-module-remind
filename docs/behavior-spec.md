# Remind 预期表现表

> **规范依据**：本文件遵循 `Chrona/docs/specs/README.md` 中的预期表现表规范。
> 只描述外部可观测行为，后续测试标题引用 `[REMIND-NNN]`。`tested` 表示静态核查到明确的已有自动化断言，本次未执行测试，未作隔离验收。

- **模块 / 子系统**：`remind`
- **仓库位置**：`chrona-module-remind`
- **ID 前缀**：`REMIND`
- **最近核对**：`2026-12-05`（commit: `9aecc96`）

---

## 1. 职责范围与非目标

- **职责范围**：`create`、`list`、`cancel`，一次性及重复文字提醒，到期向 Notify 提交通知，登记提醒列表页面。提醒与投递回执共用具名 SQLite 资源 `reminders`。
- **明确非目标（Out of Scope）**：实际通知渠道、外部送达、通用内核日程和任意任务执行。

---

## 2. 核心功能预期表现表

| ID | 场景 / 前置条件 (Given) | 触发动作 (When) | 预期表现 (Then) | 异常 / 边界表现 | 验证层级与用例 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `REMIND-001` | 有合法规则、标签、文字 | `create` | 返回 key、active、nextAt；同规则、修剪后的文字和标签、截止、时区复用同一提醒 | 首次计算须严格晚于当前时刻，可等于截止时刻；过期、空文字、非法字段、格式和时区无新增记录 | `Unit` `reminders.bun.test.ts`（create trims text and label, returns the same reminder, and allows nextAt equal to until；create rejects malformed inputs and inactive time ranges before saving a reminder，断言重复结果完全相等、非法后空列表） | `tested` |
| `REMIND-002` | 指定一次、每日、每周、间隔规则 | 计算下一次提醒 | `at` 带偏移时间归一为 UTC；每日/周按 IANA 时区，春季不存在的时刻跳过，秋季重复时刻均有机会；间隔按实际经过时间 5–10080 分钟 | 非法日期、时区、星期和时分拒绝，结果严格递增 | `Unit` `rules.bun.test.ts`（an at rule normalizes its offset and fires strictly after the reference instant；nextOccurrence handles %s；scheduleRuleSchema rejects %s；generated intervals outside the supported range are rejected；generated recurring schedules advance strictly from each occurrence，断言具体 UTC 与边界） | `tested` |
| `REMIND-003` | 存在多个不同时间及同时间提醒 | `list` | upcoming=true 默认 20 条活动提醒，按 nextAt、key 排序，必要时返回 nextOffset；默认全部非取消提醒 | 空页返回空列表；limit 1–100、offset 非负整数，否则拒绝 | `Unit` `reminders.bun.test.ts`（list paginates by next time and key, including ties across a page boundary；list and cancel reject invalid arguments without changing a reminder，断言分页无遗漏与非法不改数据） | `tested` |
| `REMIND-004` | 存在提醒 | `cancel` | 首次取消 true，后续取消 false，列表不再显示；不存在 false | 与通知提交交错时，晚回执不能恢复已取消状态，重启后仍取消 | `Integration` `integration/remind-delivery.bun.test.ts`（cancel stays authoritative after a late receipt and restart，断言取消后空列表、重复 false、仅一次通知提交），`Unit` `reminders.bun.test.ts`（list and cancel reject invalid arguments without changing a reminder） | `tested` |
| `REMIND-005` | 一次提醒到期或周期到达截止 | 定时处理 | 只提交一次对应 occurrence key 的 `notify.send`，返回有效通知回执后一次提醒 finished；周期更新 nextAt，截止时刻可提交 | 超过截止跳过；同一时刻重复 tick 不增通知次数，重启保留终态 | `Integration` `integration/remind-delivery.bun.test.ts`（the one-shot dispatch at the deadline stays finished across restart；an occurrence past its deadline is skipped and a recurring occurrence at the deadline is sent，断言提交次数、finished、nextAt null），`Unit` `reminders.bun.test.ts`（generated repeated ticks within one store dispatch each occurrence key exactly once） | `tested` |
| `REMIND-006` | 一次通知提交结果未知或回执格式错误 | 定时处理及重启 | 一次提醒为 unknown，upcoming 排除该条，原 occurrence 不重放 | 保留原时间以核查通知历史；已收到通知排队回执仍不能证明实际送达 | `Integration` `integration/remind-delivery.bun.test.ts`（a malformed receipt leaves a one-shot unknown without replay after restart，断言 unknown、空 upcoming 与一次提交） | `tested` |
| `REMIND-007` | 周期提醒提交回复丢失 | 重启后定时处理 | 原 occurrence 未知，不重放；后续从恢复时刻计算下一次，若超过截止则 finished | 恢复时跳过陈旧发生时刻；每次新 occurrence 使用独立 key | `Integration` `integration/remind-delivery.bun.test.ts`（a recurring reminder with a lost reply %s，断言 unknown 后 active 或 finished、旧 key 一次及新 key 单次） | `tested` |
| `REMIND-008` | 持续存在失败或大量到期项 | 定时处理 | 逐批处理到期提醒，单次至多 100，失败后后续 tick 可推进其他提醒 | 终态不占用待发送列表，大批量队尾可在后续 tick 完成；失败日志记录结构化原因 | `Unit` `reminders.bun.test.ts`（`[REMIND-008]`，覆盖 102 个尾部提醒、失败头部、终态及结构化诊断） | `tested` |
| `REMIND-009` | 应用激活 | 打开提醒页面 | 登记 document 布局页面 `main`，展示列表、下次时间、状态与刷新 | 列表查询异常可重试；未知状态提示核查本次通知，未确认的发生时间不显示为下次提醒；周期恢复见 `REMIND-007` | `Browser` [reminder-notifications.browser-test.ts](../../chrona-module-web/integration/reminder-notifications.browser-test.ts)（`[REMIND-009]`，真实登记页面和列表，受控加载失败和未知回执，覆盖五态及三视口） | `tested` |
| `REMIND-010` | 用户核查未知通知或失败 | 查阅提醒与通知历史 | 能辨认一次与周期的结果未知、原 occurrence 与后续是否恢复 | 结构化失败原因和原通知关联的可见查询待补；无自动猜测重放 | `Integration` / `Browser` 待补诊断与文案一致性 | `planned` |

---

## 3. 模块级不变量与状态转换

- **`REMIND-090`**：active 到期转 unknown，确认提交后转 active 或 finished。unknown 一次提醒保留待核查，周期可前进至下一次发生时刻或 finished（`REMIND-005`–`REMIND-007`）。
- **`REMIND-091`**：取消优先于晚回执，重复创建返回相同提醒的当前状态，取消和结束保留身份（`REMIND-001`、`REMIND-004`、`REMIND-005`）。

- **关联全局不变量**：`INV-003`、`INV-010`。

---

## 4. UI 与交互预期

[WEB-070] 右栏使用 `list` 读取当前用户的提醒，独立于 Chat 会话。浏览器验证见 `../chrona-module-web/chat-viewport.browser-test.ts`。

### 4.1 必需状态覆盖

| 状态 | 预期可见表现 | 主要操作 / 下一步 | 验证用例 |
| :--- | :--- | :--- | :--- |
| **空态 (Empty)** | `No reminders yet` 及对话中创建提醒的引导 | 在 Chat 描述时间和内容，刷新 | `Browser` `[REMIND-009]` |
| **加载态 (Loading)** | `Loading reminders…`，刷新显示加载反馈 | 等待数据，避免重复操作 | `Browser` `[REMIND-009]` |
| **错误态 (Error)** | `Could not load reminders.` | Retry | `Browser` `[REMIND-009]` |
| **等待态 (Waiting)** | Scheduled 和下次时间；Delivery needs review 提示核查本次通知 | 刷新或核查通知历史 | `Browser` `[REMIND-009]` |
| **完成态 (Done)** | Finished，无下次时间 | 刷新、在对话创建新提醒 | `Browser` `[REMIND-009]` |

### 4.2 布局与文案检查
- [ ] 英文优先，中文 locale 对应翻译，避免不必要内部术语；中文页面文案待浏览器验收。
- [x] `1440×900`、`1024×768`、`390×844` 三视口可刷新和重试，页面无横向滚动（`[REMIND-009]`）。

---

## 5. 变更记录（仅记录行为级变更）

| 日期 | 涉及 ID | 变更说明 |
| :--- | :--- | :--- |
| `2026-12-05` | `REMIND-001`–`REMIND-010`、`REMIND-090`–`REMIND-091` | 初版建立，静态核对源码与已有测试，未运行。 |
