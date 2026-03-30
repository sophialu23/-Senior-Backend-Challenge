/**
 * 结构化日志：每行一条 JSON，便于采集与检索；必须包含 traceId（由调用方传入）。
 */
export function logStructured(payload: Record<string, unknown>): void {
    console.log(JSON.stringify(payload));
}
