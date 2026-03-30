import * as fs from 'fs';
import * as path from 'path';

/**
 * 仓库根目录下的 failed-records/（从 dist 或 src 解析）。
 */
export function getFailedRecordsDir(): string {
    return path.resolve(__dirname, '../../../..', 'failed-records');
}

export async function writeWorkerDeadLetter(entry: {
    jobId: string;
    traceId: string;
    reason: string;
    payload: unknown;
    issues?: unknown;
}): Promise<string> {
    const dir = getFailedRecordsDir();
    fs.mkdirSync(dir, { recursive: true });
    const filename = `worker-dlq-${entry.jobId}-${Date.now()}.json`;
    const filepath = path.join(dir, filename);
    await fs.promises.writeFile(filepath, JSON.stringify(entry, null, 2), 'utf-8');
    return filepath;
}
