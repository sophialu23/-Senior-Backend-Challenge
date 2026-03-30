/**
 * Process Chaos Data — 读取 debug-payloads/chaos-data-samples.json，逐条 Zod 校验，
 * 合法记录计入 processed，非法记录写入 failed-records/ 并输出统计。
 */

import * as fs from 'fs';
import * as path from 'path';
import { chaosRecordSchema } from '@senior-challenge/shared-types';

const CHAOS_FILE = path.join(__dirname, '../debug-payloads/chaos-data-samples.json');

function logStructured(payload: Record<string, unknown>): void {
    console.log(JSON.stringify(payload));
}

function processRecord(
    raw: unknown,
    batchTraceId: string,
    index: number,
): { ok: true } | { ok: false; reason: string; payload: unknown } {
    const parsed = chaosRecordSchema.safeParse(raw);
    if (!parsed.success) {
        const first = parsed.error.issues[0];
        const field = first?.path?.length ? String(first.path[0]) : 'unknown';
        logStructured({
            event: 'ValidationFailed',
            traceId: batchTraceId,
            field,
            rawValue: raw,
            message: first?.message ?? 'validation failed',
            recordIndex: index,
        });
        return {
            ok: false,
            reason: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
            payload: raw,
        };
    }

    logStructured({
        event: 'RecordProcessed',
        traceId: batchTraceId,
        recordId: parsed.data.id,
        recordIndex: index,
    });
    return { ok: true };
}

async function main(): Promise<void> {
    const batchTraceId = `chaos-batch-${Date.now()}`;

    if (!fs.existsSync(CHAOS_FILE)) {
        console.error(`Missing file: ${CHAOS_FILE}`);
        process.exit(1);
    }

    const raw = JSON.parse(fs.readFileSync(CHAOS_FILE, 'utf-8')) as unknown;
    if (!Array.isArray(raw)) {
        console.error('chaos-data-samples.json must be a JSON array');
        process.exit(1);
    }

    let processed = 0;
    const failures: Array<{ reason: string; payload: unknown }> = [];

    raw.forEach((item, index) => {
        const result = processRecord(item, batchTraceId, index);
        if (result.ok) {
            processed += 1;
        } else {
            failures.push({ reason: result.reason, payload: result.payload });
        }
    });

    const failedDir = path.join(__dirname, '../failed-records');
    fs.mkdirSync(failedDir, { recursive: true });

    let failedPath = '';
    if (failures.length > 0) {
        const filename = `batch-${Date.now()}.json`;
        failedPath = path.join(failedDir, filename);
        fs.writeFileSync(
            failedPath,
            JSON.stringify(
                {
                    traceId: batchTraceId,
                    failedAt: new Date().toISOString(),
                    count: failures.length,
                    records: failures,
                },
                null,
                2,
            ),
            'utf-8',
        );
    }

    console.log(`✅ Processed: ${processed} records`);
    console.log(`⚠️ Skipped (validation failed): ${failures.length} records`);
    if (failedPath) {
        console.log(`📁 Failed records saved to: failed-records/${path.basename(failedPath)}`);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
