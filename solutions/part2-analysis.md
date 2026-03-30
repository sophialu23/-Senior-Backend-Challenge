# 第二部分：架构治理 — Single Source of Truth

## 问题根因分析

### 1. 发现的问题点

- **LegacyApp (`analysis.service.ts`)** 在创建任务时调用 `calculateQuickDemographics`，把“假”的 demographics 写入 MongoDB，并在 **2 秒后** 通过 `delayedUpdate` 再次无条件覆盖同一条 `analysis_jobs` 记录。
- **WorkerService (`analysis.processor.ts`)** 异步拉取任务后，将第三方 API 计算得到的 demographics 写入**同一条记录**的同一字段。
- 两条写入路径互不感知，**后写入者覆盖先写入者**。若 Worker 先于 `setTimeout` 完成，延迟更新会覆盖正确结果，用户刷新会看到 demographics **闪烁或回退**。

### 2. 竞态条件详解

```
时间线（修复前）：
T0: API 创建 job，写入 quick demographics（低置信度随机值）
T1: 消息入队
T2: Worker 拉取，写入完整 demographics，status=COMPLETED
T3: LegacyApp 的 setTimeout 触发 delayedUpdate，再次 $set demographics
    → 用户最终看到的是 T3 的“假数据”，或若 T3 与 T2 交错，表现为闪烁
```

## 我的重构方案

### 1. 设计原则

- **单一写入源**：只有 Worker 根据业务规则更新 `demographics` 与终态 `COMPLETED` / `FAILED`。
- **API 层只编排**：LegacyApp 只创建 `PENDING` 记录、递增初始 `version`、发布 `AnalysisRequested` 事件。
- **乐观锁**：每条文档维护 `version`；状态迁移与结果写入使用 `updateOne` 条件 `{ jobId, status, version }`，成功后再 `$inc: { version: 1 }`，避免并发下的脏写。

### 2. 具体修改

#### LegacyApp 修改

- 文件：`apps/legacy-app/src/analysis/analysis.service.ts`
- 删除：`calculateQuickDemographics`、`delayedUpdate`、`setTimeout` 及创建时的 demographics 写入。
- 创建 job 时：`status: 'PENDING'`，`version: 1`，不包含 demographics。

#### WorkerService 修改

- 文件：`apps/worker-service/src/processors/analysis.processor.ts`
- `PENDING` → `PROCESSING`：匹配 `status === 'PENDING'` 且当前 `version`，更新后 `$inc` version。
- `COMPLETED` / `FAILED`：匹配 `status === 'PROCESSING'` 且过渡后的 `version`，再写入结果并 `$inc` version。
- 连接：在 `process` 入口 `ensureConnected()`，避免构造函数里未 await 的连接问题。

#### 依赖

- `apps/legacy-app/package.json` 与 `apps/worker-service/package.json` 增加 `@senior-challenge/shared-types` 的 `workspace:*`，便于 TypeScript 解析包名导入。

### 3. 状态机设计

```
PENDING (version=1)
  → Worker: PENDING→PROCESSING + version++
  → (成功) PROCESSING→COMPLETED + demographics + version++
  → (失败) PROCESSING→FAILED + version++
```

LegacyApp 创建后**不再**参与状态或 demographics 的更新。

## 验收结果

在本地启动 MongoDB（`docker-compose up -d`）后：

1. 启动 `pnpm run start:legacy` 与 `pnpm run start:worker`。
2. `POST /api/analysis` 创建任务，用 `GET /api/analysis/:jobId` 多次轮询直到 `COMPLETED`。
3. 预期：demographics 与 Worker 计算结果一致，**刷新无闪烁**；无 Legacy 延迟覆盖。

若 MongoDB 未运行，Worker 与 Legacy 会连接失败，需先起数据库。
