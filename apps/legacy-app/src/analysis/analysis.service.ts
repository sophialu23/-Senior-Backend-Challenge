import { Injectable, Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../shared/database/database.service';
import { MessageQueueService } from '../shared/message-queue/message-queue.service';
import { CreateAnalysisDto } from './models/create-analysis.dto';
import type { AnalysisJob, AnalysisRequestedEvent } from '@senior-challenge/shared-types';

/**
 * Analysis Service — 仅负责任务创建与消息分发。
 * 计算与 demographics 写入由 WorkerService 作为唯一真相来源完成。
 */
@Injectable()
export class AnalysisService {
    private readonly logger = new Logger(AnalysisService.name);

    constructor(
        private readonly databaseService: DatabaseService,
        private readonly messageQueueService: MessageQueueService,
    ) { }

    /**
     * 创建分析任务：持久化 PENDING 记录（含乐观锁版本号）并发队列事件，不做任何 demographics 计算。
     */
    async createAnalysis(dto: CreateAnalysisDto): Promise<AnalysisJob> {
        const jobId = uuidv4();
        const now = new Date().toISOString();

        const job: AnalysisJob = {
            jobId,
            userId: dto.userId,
            dataUrl: dto.dataUrl,
            status: 'PENDING',
            createdAt: now,
            updatedAt: now,
            version: 1,
        };

        await this.databaseService.saveJob(job);
        const traceId = uuidv4();
        this.logger.log(
            JSON.stringify({
                event: 'JobCreated',
                traceId,
                jobId,
                userId: dto.userId,
            }),
        );

        const event: AnalysisRequestedEvent = {
            eventType: 'AnalysisRequested',
            jobId,
            userId: dto.userId,
            dataUrl: dto.dataUrl,
            timestamp: now,
            traceId,
        };

        await this.messageQueueService.publishEvent(event);

        return job;
    }

    /**
     * Gets an analysis job by ID.
     */
    async getAnalysisById(jobId: string): Promise<AnalysisJob | null> {
        return this.databaseService.findJobById(jobId);
    }
}
