import { type JsonValue } from './json.js';
export type ToolServiceApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface ToolServiceApiGrant {
    method: ToolServiceApiMethod;
    path: string;
}
export interface ToolServiceToolManifest {
    name: string;
    title: string;
    description: string;
    inputSchema: Record<string, JsonValue>;
    outputSchema?: Record<string, JsonValue>;
    api: ToolServiceApiGrant[];
}
export interface ToolServiceManifestV1 {
    version: 1;
    service: {
        id: string;
        name: string;
        description: string;
    };
    tools: ToolServiceToolManifest[];
}
export type ToolServiceManifest = ToolServiceManifestV1;
export interface ToolServiceAuthorizationContract {
    tool: string;
    api: ToolServiceApiGrant[];
}
export declare class ToolServiceManifestError extends Error {
    name: string;
}
export declare function validToolServiceRoutePattern(value: unknown): value is string;
export declare function parseToolServiceManifest(value: ToolServiceManifestV1): ToolServiceManifestV1;
export declare function parseToolServiceManifest(value: unknown): ToolServiceManifest;
export declare function toolServiceManifestDigest(manifest: ToolServiceManifest): string;
export declare function toolServiceAuthorizationContracts(manifest: ToolServiceManifest): ToolServiceAuthorizationContract[];
export declare function matchesToolServiceApiGrant(grant: ToolServiceApiGrant, method: string, pathname: string): boolean;
