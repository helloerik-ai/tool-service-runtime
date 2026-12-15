export declare const TOOL_SERVICE_MANIFEST_PATH = "/.well-known/erik-tool-service.json";
export declare const TOOL_SERVICE_REGISTRATION_PATH = "/api/tool-service/register";
export declare const TOOL_SERVICE_INVOCATION_CLAIM_PATH = "/api/tool-service/invocation/claim";
export declare const TOOL_SERVICE_INVOCATION_PREFIX = "/erik/tool-service/tools/";
export declare const TOOL_SERVICE_HEADERS: {
    readonly service: "X-Erik-Tool-Service";
    readonly tool: "X-Erik-Tool";
    readonly invocation: "X-Erik-Invocation";
    readonly deadline: "X-Erik-Deadline";
};
export declare function toolServiceInvocationPath(toolName: string): string;
