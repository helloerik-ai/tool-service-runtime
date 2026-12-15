export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | {
    [key: string]: JsonValue;
};
export declare function record(value: unknown): Record<string, unknown> | undefined;
export declare function assertSafeJson(value: unknown, label: string, options: {
    maxBytes: number;
    maxDepth?: number;
}): asserts value is JsonValue;
