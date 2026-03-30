# 第三部分：可观测性与容错

## 脏数据分析

`debug-payloads/chaos-data-samples.json` 中典型问题包括：年龄为字符串（如 `"25+"`）、`null`、不可解析文本（`"thirty"`）、越界数值；`tags` 为逗号分隔字符串；`engagementScore` 为字符串或非 0–1 数值；`email` 不符合格式；必填字段缺失（`gender` / `age` 等）。

## 解决方案概要

### 1. Runtime Validation（Zod）

- **Chaos 批处理**：`packages/shared-types/src/schemas/chaos.ts` 中 `chaosRecordSchema` + `superRefine` 校验邮箱、年龄、性别、国家、分数、`tags`。
- **Worker 第三方响应**：`packages/shared-types/src/schemas/third-party.ts` 中 `validateThirdPartyApiResponse()`，确保在映射为 `Demographics` 前至少存在可用的年龄 / 国家 / 性别 / 分数等信号。

### 2. 错误处理

- Chaos：`process-chaos.ts` 对失败记录汇总写入 `failed-records/batch-<timestamp>.json`（含 `reason` 与原始 `payload`）。
- Worker：校验失败或处理异常时写入 `failed-records/worker-dlq-<jobId>-<timestamp>.json`，并将任务置为 `FAILED`（不抛崩溃）。

### 3. 结构化日志

- Worker 使用 `logStructured()`，每行 JSON，包含 `event`、`traceId`、`jobId` 等；`ValidationFailed` 含 `field` 与 `rawValue`。
- LegacyApp 创建任务时生成 `traceId`（UUID），写入 `AnalysisRequestedEvent` 并在创建日志中输出。

### 4. Trace ID

- `apps/legacy-app/src/analysis/analysis.service.ts`：`createAnalysis` 中 `traceId: uuidv4()`，随事件进入 Worker。

## 验收结果

```bash
pnpm run process:chaos
```

示例输出：

```
✅ Processed: 5 records
⚠️ Skipped (validation failed): 7 records
📁 Failed records saved to: failed-records/batch-<timestamp>.json
```

（具体数字以 `chaos-data-samples.json` 为准。）
