export interface RegisterToolServiceOptions {
    apiUrl: string;
    serviceId: string;
    expectedDomain: string;
    secret: string;
    fetcher?: typeof fetch;
}
export interface ToolServiceRegistrationResult {
    id: string;
    domain: string;
    manifestRevision: number;
    manifestDigest: string;
}
export declare class ToolServiceRegistrationError extends Error {
    readonly status: number;
    constructor(status: number);
}
export declare function registerToolService(input: RegisterToolServiceOptions): Promise<ToolServiceRegistrationResult>;
