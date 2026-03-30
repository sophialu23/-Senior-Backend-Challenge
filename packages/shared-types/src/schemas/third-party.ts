import { z } from 'zod';
import type { ThirdPartyApiResponse } from '../types';

const thirdPartyDataInnerSchema = z
    .object({
        age: z.union([z.number(), z.string(), z.null()]).optional(),
        gender: z.union([z.string(), z.null()]).optional(),
        country: z.union([z.string(), z.null()]).optional(),
        city: z.union([z.string(), z.null()]).optional(),
        tags: z.union([z.array(z.string()), z.string(), z.null()]).optional(),
        score: z.union([z.number(), z.string(), z.null()]).optional(),
    })
    .superRefine((data, ctx) => {
        const ageOk =
            data.age !== null &&
            data.age !== undefined &&
            (typeof data.age === 'number' ||
                (typeof data.age === 'string' && /^\d/.test(data.age)));
        const countryOk = typeof data.country === 'string' && data.country.trim() !== '';
        const genderOk = typeof data.gender === 'string' && data.gender.trim() !== '';
        const scoreOk =
            (typeof data.score === 'number' && Number.isFinite(data.score)) ||
            (typeof data.score === 'string' &&
                data.score.trim() !== '' &&
                !Number.isNaN(parseFloat(data.score)));

        if (!ageOk && !countryOk && !genderOk && !scoreOk) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Third-party data has no usable age, gender, country, or score',
            });
        }
    });

const thirdPartyResponseSchema = z.object({
    success: z.literal(true),
    data: thirdPartyDataInnerSchema,
});

export type ValidatedThirdPartyData = z.infer<typeof thirdPartyDataInnerSchema>;

export type ThirdPartyValidationFailure = {
    issues: Array<z.ZodIssue | { message: string; path: (string | number)[] }>;
};

/**
 * 校验模拟第三方 API 响应；通过后可安全映射为 Demographics。
 */
export function validateThirdPartyApiResponse(
    response: ThirdPartyApiResponse,
): { success: true; data: z.infer<typeof thirdPartyDataInnerSchema> } | { success: false; error: ThirdPartyValidationFailure } {
    if (!response.success) {
        return {
            success: false,
            error: {
                issues: [{ message: 'API reported success: false', path: [] }],
            },
        };
    }

    const parsed = thirdPartyResponseSchema.safeParse(response);
    if (!parsed.success) {
        return { success: false, error: { issues: parsed.error.issues } };
    }
    return { success: true, data: parsed.data.data };
}
