import { type JsonValue } from './json.js';
import { type ToolServiceApiGrant } from './manifest.js';
export type ToolServiceHeaderSource = Headers | Record<string, string | string[] | undefined>;
export interface ToolServiceInvocationRequest {
    serviceId: string;
    toolName: string;
    invocationId: string;
    credential: string;
    deadline: Date;
    signal: AbortSignal;
}
export interface ToolServiceInvocation extends ToolServiceInvocationRequest {
    actorId: string;
    organizationId: string;
    conversationId?: string;
    manifestRevision: number;
    api: ToolServiceApiGrant[];
}
export type ToolServiceInvocationErrorCode = 'missing' | 'empty' | 'multiple' | 'wrong-identity' | 'invalid' | 'expired' | 'claim-failed';
export declare class ToolServiceInvocationError extends Error {
    readonly code: ToolServiceInvocationErrorCode;
    readonly field: string;
    readonly status: number;
    constructor(code: ToolServiceInvocationErrorCode, field: string, status?: number);
}
export declare function parseToolServiceInvocationRequest(source: ToolServiceHeaderSource, expected: {
    serviceId: string;
    toolName: string;
}, options?: {
    now?: () => number;
    signal?: AbortSignal;
}): ToolServiceInvocationRequest;
export declare function claimToolServiceInvocation(input: {
    apiUrl: string;
    request: ToolServiceInvocationRequest;
    fetcher?: typeof fetch;
}): Promise<ToolServiceInvocation>;
export declare function parseToolServiceArguments(value: unknown): Record<string, JsonValue>;
export type ToolServiceErrorOutcome = 'not-started' | 'unknown';
export interface ToolServiceErrorResult {
    error: {
        code: string;
        message: string;
        outcome: ToolServiceErrorOutcome;
    };
}
export interface ToolServiceSuccessResult {
    result: JsonValue;
}
export type ToolServiceResult = ToolServiceSuccessResult | ToolServiceErrorResult;
export declare function parseToolServiceResult(status: number, value: unknown): ToolServiceResult;
export declare function delegatedErikApiHeaders(credential: string): {
    Authorization: string;
    Accept: 'application/json';
};
