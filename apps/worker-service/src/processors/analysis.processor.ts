import mongoose from 'mongoose';
import {
    type AnalysisRequestedEvent,
    type Demographics,
    type ThirdPartyApiResponse,
    type ValidatedThirdPartyData,
    validateThirdPartyApiResponse,
} from '@senior-challenge/shared-types';
import type { MessageProcessor } from './processor.interface';
import { logStructured } from '../lib/structured-log';
import { writeWorkerDeadLetter } from '../lib/dead-letter';

const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://localhost:27017/analysis_db';

/**
 * Analysis Processor — 队列消费者的唯一写入方：状态与 demographics 均在此更新，配合 version 乐观锁避免脏写。
 * 第三方数据经 Zod 校验；失败写入 dead-letter 并结构化日志。
 */
export class AnalysisProcessor implements MessageProcessor {
    private connection: mongoose.Connection | null = null;

    private async ensureConnected(): Promise<void> {
        if (mongoose.connection.readyState === 1) {
            this.connection = mongoose.connection;
            return;
        }
        await mongoose.connect(MONGODB_URI);
        this.connection = mongoose.connection;
        logStructured({ event: 'MongoConnected', traceId: 'worker-bootstrap' });
    }

    private async transitionToProcessing(jobId: string, traceId: string): Promise<number | null> {
        const collection = this.connection?.collection('analysis_jobs');
        if (!collection) {
            return null;
        }

        const doc = await collection.findOne({ jobId });
        if (!doc || doc.status !== 'PENDING') {
            logStructured({
                event: 'JobSkipped',
                traceId,
                jobId,
                reason: `not PENDING (status=${doc?.status ?? 'missing'})`,
            });
            return null;
        }

        const expectedVersion = typeof doc.version === 'number' ? doc.version : 1;

        const result = await collection.updateOne(
            { jobId, status: 'PENDING', version: expectedVersion },
            {
                $set: { status: 'PROCESSING', updatedAt: new Date().toISOString() },
                $inc: { version: 1 },
            },
        );

        if (result.modifiedCount !== 1) {
            logStructured({
                event: 'OptimisticLockFailed',
                traceId,
                jobId,
                stage: 'PENDING_TO_PROCESSING',
            });
            return null;
        }

        return expectedVersion + 1;
    }

    async process(event: AnalysisRequestedEvent): Promise<void> {
        await this.ensureConnected();

        const { jobId, dataUrl } = event;
        const traceId = event.traceId ?? 'no-trace';

        logStructured({ event: 'JobStarted', traceId, jobId, dataUrl });

        const versionInProcessing = await this.transitionToProcessing(jobId, traceId);
        if (versionInProcessing === null) {
            return;
        }

        try {
            const apiResponse = await this.callThirdPartyApi(dataUrl);
            const validated = validateThirdPartyApiResponse(apiResponse);

            if (!validated.success) {
                const first = validated.error.issues[0];
                const field =
                    first && 'path' in first && first.path?.length
                        ? String(first.path[0])
                        : 'unknown';
                logStructured({
                    event: 'ValidationFailed',
                    traceId,
                    jobId,
                    field,
                    rawValue: apiResponse,
                });

                await writeWorkerDeadLetter({
                    jobId,
                    traceId,
                    reason: 'Third-party API response validation failed',
                    payload: apiResponse,
                    issues: validated.error.issues,
                });

                await this.failJob(jobId, versionInProcessing, traceId);
                logStructured({ event: 'JobFailedValidation', traceId, jobId });
                return;
            }

            const demographics = this.mapValidatedDataToDemographics(validated.data);
            await this.completeJobWithResults(jobId, demographics, versionInProcessing, traceId);
            logStructured({ event: 'JobCompleted', traceId, jobId });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logStructured({
                event: 'ProcessingError',
                traceId,
                jobId,
                message,
            });
            await writeWorkerDeadLetter({
                jobId,
                traceId,
                reason: message,
                payload: { dataUrl },
            }).catch(() => undefined);
            await this.failJob(jobId, versionInProcessing, traceId);
        }
    }

    private async callThirdPartyApi(dataUrl: string): Promise<ThirdPartyApiResponse> {
        await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 1000));

        const scenarios: ThirdPartyApiResponse[] = [
            {
                success: true,
                data: {
                    age: 28,
                    gender: 'female',
                    country: 'US',
                    city: 'New York',
                    tags: ['fashion', 'travel'],
                    score: 0.85,
                },
            },
            {
                success: true,
                data: {
                    age: '25+',
                    gender: 'male',
                    country: 'UK',
                    city: null,
                    tags: 'lifestyle,food',
                    score: '0.72',
                },
            },
            {
                success: true,
                data: {
                    age: null,
                    gender: undefined,
                    country: 'CA',
                    city: 'Toronto',
                    tags: null,
                    score: null,
                },
            },
        ];

        return scenarios[Math.floor(Math.random() * scenarios.length)];
    }

    private mapValidatedDataToDemographics(data: ValidatedThirdPartyData): Demographics {
        return {
            ageRange: this.calculateAgeRange(data.age),
            gender: data.gender ?? undefined,
            location: data.country ?? undefined,
            interests: this.normalizeInterests(data.tags),
            confidence: this.normalizeScore(data.score),
        };
    }

    private normalizeInterests(tags: unknown): string[] | undefined {
        if (Array.isArray(tags)) {
            return tags.filter((t): t is string => typeof t === 'string');
        }
        if (typeof tags === 'string') {
            return tags.split(',').map((s) => s.trim()).filter(Boolean);
        }
        return undefined;
    }

    private normalizeScore(score: unknown): number | undefined {
        if (typeof score === 'number' && !Number.isNaN(score)) {
            return score;
        }
        if (typeof score === 'string') {
            const n = parseFloat(score);
            return Number.isNaN(n) ? undefined : n;
        }
        return undefined;
    }

    private calculateAgeRange(age: unknown): string | undefined {
        if (typeof age === 'number' && !Number.isNaN(age)) {
            return this.ageRangeFromNumber(age);
        }
        if (typeof age === 'string') {
            const match = age.match(/^(\d+)/);
            if (match) {
                const n = parseInt(match[1], 10);
                if (!Number.isNaN(n)) {
                    return this.ageRangeFromNumber(n);
                }
            }
        }
        return undefined;
    }

    private ageRangeFromNumber(age: number): string {
        if (age < 18) return 'under-18';
        if (age < 25) return '18-24';
        if (age < 35) return '25-34';
        if (age < 45) return '35-44';
        if (age < 55) return '45-54';
        return '55+';
    }

    private async completeJobWithResults(
        jobId: string,
        demographics: Demographics,
        expectedVersion: number,
        traceId: string,
    ): Promise<void> {
        const collection = this.connection?.collection('analysis_jobs');
        if (!collection) {
            return;
        }

        const result = await collection.updateOne(
            { jobId, status: 'PROCESSING', version: expectedVersion },
            {
                $set: {
                    status: 'COMPLETED',
                    demographics,
                    updatedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                },
                $inc: { version: 1 },
            },
        );

        if (result.modifiedCount !== 1) {
            logStructured({
                event: 'OptimisticLockFailed',
                traceId,
                jobId,
                stage: 'COMPLETED',
            });
        }
    }

    private async failJob(jobId: string, expectedVersion: number, traceId: string): Promise<void> {
        const collection = this.connection?.collection('analysis_jobs');
        if (!collection) {
            return;
        }

        const result = await collection.updateOne(
            { jobId, status: 'PROCESSING', version: expectedVersion },
            {
                $set: { status: 'FAILED', updatedAt: new Date().toISOString() },
                $inc: { version: 1 },
            },
        );

        if (result.modifiedCount !== 1) {
            logStructured({
                event: 'OptimisticLockFailed',
                traceId,
                jobId,
                stage: 'FAILED',
            });
        }
    }
}
