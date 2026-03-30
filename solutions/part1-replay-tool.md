# 第一部分：Capture & Replay

## 方案概述

1. **Capture**：在 `CAPTURE_MODE=true` 时，`apps/worker-service/src/middleware/capture.middleware.ts` 在消费「模拟 SQS」消息前，将完整 `AnalysisRequestedEvent` JSON 写入仓库根目录 `debug-payloads/job-{jobId}-{timestamp}.json`。
2. **Replay**：`scripts/replay-event.ts` 读取指定文件，校验载荷后直连 `AnalysisProcessor.process()`，不依赖队列轮询。

## 关键文件

- `apps/worker-service/src/middleware/capture.middleware.ts` — `captureSqsPayloadIfEnabled()`
- `apps/worker-service/src/queue-poller.ts` — 在处理前调用 capture
- `scripts/replay-event.ts` — CLI `--file=...`

## 验收命令

```bash
# 终端 1：MongoDB
docker compose up -d

# 终端 2：Worker（捕获模式）
CAPTURE_MODE=true pnpm run start:worker

# 终端 3：创建任务（会写入 local-queue 并被 Worker 消费）
curl -X POST http://localhost:3000/api/analysis \
  -H 'Content-Type: application/json' \
  -d '{"userId":"user-123","dataUrl":"https://example.com/data.json"}'

# 应在 debug-payloads/ 下出现 job-<uuid>-<timestamp>.json

# 重放（另开终端，无需 Worker 轮询处理同一文件也可先复制 payload 到固定文件名）
pnpm run replay -- --file=debug-payloads/job-<your-file>.json
```

## 验收结果

将 `pnpm run replay` 的终端输出粘贴到下方（成功时应看到 `Job completed` 或处理日志与 `✅ Replay finished successfully`）。

```text
# 粘贴输出
```
