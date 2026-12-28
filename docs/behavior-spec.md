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
| `REMIND-001` | 有合法规则、标签、文字 | `create` | 返回 key、active、nextAt；同参复用未取消的提醒；取消后新请求使用新键，带原调用身份的重放只返回旧记录 | 首次计算须严格晚于当前时刻，可等于截止时刻；过期、空文字、非法字段、格式和时区无新增记录 | `Unit` `reminders.bun.test.ts`（create preserves text and label, returns the same reminder, and allows nextAt equal to until；create rejects malformed inputs and inactive time ranges before saving a reminder，断言重复结果完全相等、非法后空列表） | `tested` |
| `REMIND-002` | 指定一次、每日、每周、间隔规则 | 计算下一次提醒 | `at` 带偏移时间归一为 UTC；每日/周按 IANA 时区，春季不存在的时刻跳过，秋季重复时刻均有机会；间隔按实际经过时间 正整数分钟 | 非法日期、时区、星期和时分拒绝，结果严格递增 | `Unit` `rules.bun.test.ts`（an at rule normalizes its offset and fires strictly after the reference instant；nextOccurrence handles %s；scheduleRuleSchema rejects %s；正整数间隔与非法间隔；generated recurring schedules advance strictly from each occurrence，断言具体 UTC 与边界） | `tested` |
| `REMIND-003` | 存在多个不同时间及同时间提醒 | `list` | upcoming=true 只列活动提醒，按 nextAt、key 排序，必要时返回 nextOffset；默认全部非取消提醒 | 空页返回空列表；limit 正整数、offset 非负整数，否则拒绝 | `Unit` `reminders.bun.test.ts`（list paginates by next time and key, including ties across a page boundary；list and cancel reject invalid arguments without changing a reminder，断言分页无遗漏与非法不改数据） | `tested` |
| `REMIND-004` | 存在提醒 | `cancel` | 首次取消 true，后续取消 false，列表不再显示；不存在 false | 与通知提交交错时，晚回执不能恢复已取消状态，重启后仍取消 | `Integration` `integration/remind-delivery.bun.test.ts`（cancel stays authoritative after a late receipt and restart，断言取消后空列表、重复 false、仅一次通知提交），`Unit` `reminders.bun.test.ts`（list and cancel reject invalid arguments without changing a reminder） | `tested` |
| `REMIND-005` | 一次提醒到期或周期到达截止 | 定时处理 | 按计划时刻（含截止）提交独立 occurrence key；迟到不漏发，周期沿计划时刻推进；仅 sent 可确认为 finished | 超过截止跳过；同一时刻重复 tick 不增通知次数，重启保留终态 | `Integration` `integration/remind-delivery.bun.test.ts`（the one-shot dispatch at the deadline stays finished across restart；`[REMIND-005]` 迟到 1 ms 仍按原计划送达，断言提交次数、finished、nextAt null），`Unit` `reminders.bun.test.ts`（generated repeated ticks within one store dispatch each occurrence key exactly once） | `tested` |
| `REMIND-006` | 一次通知提交结果未知或回执格式错误 | 定时处理及重启 | 一次提醒为 unknown，upcoming 排除该条，原 occurrence 不重放 | 保留原时间以核查通知历史；已收到通知排队回执仍不能证明实际送达 | `Integration` `integration/remind-delivery.bun.test.ts`（a malformed receipt leaves a one-shot unknown without replay after restart，断言 unknown、空 upcoming 与一次提交） | `tested` |
| `REMIND-007` | 周期提醒提交回复丢失 | 重启后定时处理 | 周期结果未知保留原发生时间，只查原键；确认受理后才推进计划 | 明确未受理、失败或未知不当作成功；不重放 | `Integration` `integration/remind-delivery.bun.test.ts`（`[REMIND-007]`，断言跨截止仍 unknown、原 key 只提交一次；`integration/remind-notify.bun.test.ts`（原回执核对与迟到结算）） | `tested` |
| `REMIND-008` | 持续存在失败或大量到期项 | 定时处理 | 单项失败不阻断同拍其余提醒 | 终态不占用待发送列表，队尾在同拍继续；失败日志记录结构化原因 | `Unit` `reminders.bun.test.ts`（`[REMIND-008]`，覆盖 102 个尾部提醒、失败头部、终态及结构化诊断） | `tested` |
| `REMIND-009` | 应用激活 | 打开提醒页面 | 登记 document 布局页面 `main`，展示列表、下次时间、状态与刷新 | 列表查询异常可重试；未知状态提示核查本次通知，未确认的发生时间不显示为下次提醒；周期恢复见 `REMIND-007` | `Browser` [reminder-notifications.browser-test.ts](../../chrona-module-web/integration/reminder-notifications.browser-test.ts)（`[REMIND-009]`，真实登记页面和列表，受控加载失败和未知回执，覆盖五态及三视口） | `tested` |
| `REMIND-010` | 用户核查未知通知或失败 | 查阅提醒与通知历史 | 列表区分未受理、排队、折叠、失败、未知并关联原发生时间和通知 ID；定时核对原回执，查询不发通知 | 旧表保留；仅保存未结算或非成功项，确认送达后释放核对记录，不重发 | `Integration` `integration/remind-notify.bun.test.ts` | `tested` |

---

## 3. 模块级不变量与状态转换

- **`REMIND-090`**：先持久认领，再提交；未确认不自动跨过原发生时刻，排队、折叠不表示已送达（`REMIND-005`–`REMIND-007`）。
- **`REMIND-091`**：取消优先于晚回执，重复创建返回相同提醒的当前状态，取消和结束保留身份（`REMIND-001`、`REMIND-004`、`REMIND-005`）。

- **关联全局不变量**：`INV-003`、`INV-010`。

---

## 4. UI 与交互预期

[REMIND-009] 只登记独立页面 `main`，不再提供 `workspace.sidebar` 面板。重复登记、重启和切换语言不恢复右栏；独立页继续通过 `list` 读取、筛选和刷新提醒，创建、取消、计划、投递与存量数据不变。登记检查见 `test.ts`。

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
| `2026-12-29` | `REMIND-001`–`REMIND-008`、`REMIND-010` | 区分重建与重放，按计划截止，保留单次投递结果并核对原回执。 |
| `2026-12-28` | `REMIND-009` | 移除工作区右栏提醒，只保留独立提醒页。 |
| `2026-12-05` | `REMIND-001`–`REMIND-010`、`REMIND-090`–`REMIND-091` | 初版建立，静态核对源码与已有测试，未运行。 |
