import { z } from 'zod';

/** Parse numeric age from number, "25+", or range "18-24" (uses midpoint). */
export function parseChaosAge(val: unknown): number | null {
    if (val === null || val === undefined) {
        return null;
    }
    if (typeof val === 'number') {
        if (!Number.isFinite(val)) {
            return null;
        }
        if (Number.isInteger(val) && val >= 0 && val <= 120) {
            return val;
        }
        return null;
    }
    if (typeof val === 'string') {
        const plus = val.match(/^(\d+)\+$/);
        if (plus) {
            return Math.min(120, parseInt(plus[1], 10));
        }
        const range = val.match(/^(\d+)-(\d+)$/);
        if (range) {
            const a = parseInt(range[1], 10);
            const b = parseInt(range[2], 10);
            return (a + b) / 2;
        }
        const digits = val.match(/^(\d+)$/);
        if (digits) {
            const n = parseInt(digits[1], 10);
            return n >= 0 && n <= 120 ? n : null;
        }
    }
    return null;
}

export function parseEngagementScore(val: unknown): number | null {
    if (val === null || val === undefined) {
        return null;
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
        return val >= 0 && val <= 1 ? val : null;
    }
    if (typeof val === 'string') {
        const n = parseFloat(val.trim());
        if (!Number.isNaN(n) && n >= 0 && n <= 1) {
            return n;
        }
    }
    return null;
}

/**
 * 校验 chaos-data-samples 风格记录：合法则可用于下游处理。
 */
export const chaosRecordSchema = z
    .object({
        id: z.string().min(1),
        age: z.union([z.number(), z.string(), z.null()]).optional(),
        gender: z.union([z.string(), z.null()]).optional(),
        country: z.union([z.string(), z.null()]).optional(),
        city: z.union([z.string(), z.null()]).optional(),
        tags: z.union([z.array(z.string()), z.string(), z.null()]).optional(),
        engagementScore: z.union([z.number(), z.string(), z.null()]).optional(),
        email: z.union([z.string(), z.null()]).optional(),
    })
    .superRefine((data, ctx) => {
        const email = data.email;
        if (!email || typeof email !== 'string') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['email'],
                message: 'Missing email',
            });
        } else {
            const r = z.string().email().safeParse(email);
            if (!r.success) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['email'],
                    message: 'Invalid email format',
                });
            }
        }

        const age = parseChaosAge(data.age);
        if (age === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['age'],
                message: 'Invalid or missing age',
            });
        }

        if (!data.gender || typeof data.gender !== 'string' || data.gender.trim() === '') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['gender'],
                message: 'Missing or invalid gender',
            });
        }

        if (!data.country || typeof data.country !== 'string' || data.country.trim() === '') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['country'],
                message: 'Missing or invalid country',
            });
        }

        const score = parseEngagementScore(data.engagementScore);
        if (score === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['engagementScore'],
                message: 'Invalid or missing engagementScore (expected 0–1)',
            });
        }

        if (data.tags === undefined || data.tags === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['tags'],
                message: 'Missing tags',
            });
        }
    });

export type ChaosRecord = z.infer<typeof chaosRecordSchema>;
