import * as fs from 'fs';
import * as path from 'path';
import { AnalysisProcessor } from '../apps/worker-service/src/processors/analysis.processor';
import type { AnalysisRequestedEvent } from '../packages/shared-types/src';

function getArgValue(flag: string): string | null {
    const arg = process.argv.find((item) => item.startsWith(`${flag}=`));
    if (!arg) return null;
    return arg.slice(flag.length + 1).trim();
}

function printUsage(): void {
    console.log('Usage: pnpm run replay -- --file=debug-payloads/job-xxx.json');
}

function assertValidEvent(payload: unknown): asserts payload is AnalysisRequestedEvent {
    if (!payload || typeof payload !== 'object') {
        throw new Error('Payload must be a JSON object.');
    }

    const event = payload as Partial<AnalysisRequestedEvent>;
    const requiredFields: Array<keyof AnalysisRequestedEvent> = [
        'eventType',
        'jobId',
        'userId',
        'dataUrl',
        'timestamp',
    ];

    for (const key of requiredFields) {
        if (!event[key] || typeof event[key] !== 'string') {
            throw new Error(`Invalid payload: missing or invalid "${key}".`);
        }
    }

    if (event.eventType !== 'AnalysisRequested') {
        throw new Error('Invalid payload: eventType must be "AnalysisRequested".');
    }
}

async function main(): Promise<void> {
    const fileArg = getArgValue('--file');

    if (!fileArg) {
        console.error('❌ Missing required argument: --file');
        printUsage();
        process.exit(1);
    }

    const absoluteFilePath = path.isAbsolute(fileArg)
        ? fileArg
        : path.resolve(process.cwd(), fileArg);

    if (!fs.existsSync(absoluteFilePath)) {
        console.error(`❌ File does not exist: ${absoluteFilePath}`);
        process.exit(1);
    }

    console.log('='.repeat(60));
    console.log('🔁 Replay Event Runner');
    console.log('='.repeat(60));
    console.log(`📄 Loading payload: ${absoluteFilePath}`);

    const rawContent = fs.readFileSync(absoluteFilePath, 'utf-8');
    const parsed = JSON.parse(rawContent) as unknown;
    assertValidEvent(parsed);

    const event = parsed as AnalysisRequestedEvent;
    console.log(`📨 Replaying event: ${event.eventType} for jobId=${event.jobId}`);

    const processor = new AnalysisProcessor();
    await processor.process(event);

    console.log('✅ Replay finished successfully');
}

main().catch((error) => {
    console.error('❌ Replay failed:', error instanceof Error ? error.message : error);
    process.exit(1);
});
