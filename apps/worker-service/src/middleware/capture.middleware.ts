import * as fs from 'fs';
import * as path from 'path';
import type { AnalysisRequestedEvent } from '@senior-challenge/shared-types';

/**
 * 解析仓库根目录下的 `debug-payloads/`（与 `failed-records/` 相同层级）。
 */
function getDebugPayloadsDir(): string {
    return path.resolve(__dirname, '../../../..', 'debug-payloads');
}

/**
 * 模拟 SQS 消费前的 Capture：在 `CAPTURE_MODE=true` 时将完整消息体写入 `debug-payloads/`，
 * 便于本地用 `pnpm run replay -- --file=...` 复现。
 */
export function captureSqsPayloadIfEnabled(event: AnalysisRequestedEvent): void {
    if (process.env.CAPTURE_MODE !== 'true') {
        return;
    }

    const dir = getDebugPayloadsDir();
    fs.mkdirSync(dir, { recursive: true });

    const filename = `job-${event.jobId}-${Date.now()}.json`;
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, JSON.stringify(event, null, 2), 'utf-8');
}
