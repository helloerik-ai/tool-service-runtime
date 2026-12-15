# Erik tool-service runtime

`@helloerik-ai/tool-service-runtime` is the authoritative protocol contract shared by Erik and independently deployed services that provide tools for operating Erik itself.

A tool service is not a connector. It has no organization-managed connection, provider credential, resource catalogue, setup flow or browser proxy. Operators install a service at one fixed host. Erik reviews its manifest, exposes accepted tools to embedded agents and invokes the service with short-lived authority for the person and organization running the current turn.

## Start with the story

Suppose Alice asks Erik, "Disconnect the old bookkeeping connection." The model may choose a `disconnect_connection` tool and supply a connection id, but it must not choose who Alice is, which organization she is acting in, or which Erik API routes the remote code may call.

The operator-installed `connection-tools` service solves this without moving the connection feature into erik-api or giving the service a standing administrator key:

1. Erik accepts a reviewed manifest saying that `disconnect_connection` needs `POST /api/connections/{connectionId}/disconnect`.
2. During Alice's turn, Erik creates one short-lived credential bound to Alice, her current organization, this service, this tool, this invocation and that route pattern.
3. The service claims the credential before doing work. Erik returns the authoritative context; no actor or organization comes from tool arguments.
4. The service calls the existing connection route as an ordinary Erik client. The delegated route grant is only a ceiling: the existing route still decides whether Alice may disconnect that connection.
5. The service returns a bounded result. Erik revokes the credential when the invocation settles.

Read [`docs/protocol-story.md`](docs/protocol-story.md) for the complete background, request-by-request walkthrough, failure cases and design reasoning. [`examples/connection-tool-service.ts`](examples/connection-tool-service.ts) is the corresponding type-checked implementation, and [`test/example.test.ts`](test/example.test.ts) runs it through a successful call and refusal paths.

## Package boundary

This package owns:

1. Manifest and invocation types.
2. Canonical parsing, manifest digests and immutable tool-authority contracts.
3. API route-pattern matching.
4. Strict invocation headers, arguments and result envelopes.
5. Stable protocol paths and compatibility fixtures.

The host owns registry storage, accepted revisions, credential issuance, current actor and organization resolution, route authorization and API behavior. A service owns its tool implementations, capability-specific state, idempotency records and any background processing that does not use interactive authority.

Consumers pin a full reviewed Git commit. The package is not published to npm; committed `dist/` output is part of each reviewed revision.

## Manifest v1

The service publishes `/.well-known/erik-tool-service.json`. Erik fetches it only from the operator-fixed service host, without redirects or a service-supplied destination.

```json
{
  "version": 1,
  "service": {
    "id": "connection-tools",
    "name": "Connection tools",
    "description": "Manage Erik connections."
  },
  "tools": [{
    "name": "disconnect_connection",
    "title": "Disconnect connection",
    "description": "Disconnects one connection when the acting member is authorized.",
    "inputSchema": {
      "type": "object",
      "properties": { "connectionId": { "type": "string" } },
      "required": ["connectionId"],
      "additionalProperties": false
    },
    "api": [{
      "method": "POST",
      "path": "/api/connections/{connectionId}/disconnect"
    }]
  }]
}
```

Schemas are bounded JSON Schema objects. The parser limits their encoded size and nesting and rejects prototype keys. It preserves schema keywords rather than making this package a second JSON Schema implementation. The host and model adapter remain responsible for validating arguments against the accepted schema.

Each API grant names one method and canonical public application path pattern. A `{parameter}` occupies exactly one decoded path segment. Wildcards, query patterns, encoded separators, dot segments, trailing slashes and non-`/api/` paths are refused. Query parameters do not grant another route; the existing route remains responsible for validating them.

An empty `api` array is valid. Such a tool may use service-owned state or behavior but receives a credential that authorizes no Erik API route.

## Registration and revisions

An operator provisions a stable service id, fixed host and registration secret. The service sends a liveness request to `POST /api/tool-service/register` with its registration bearer secret and `X-Erik-Tool-Service`. The registration secret is not an Erik API credential and is never used for invocation. A successful response returns the same id and domain, canonical `lastSeenAt` timestamp, and accepted manifest revision and digest; the runtime rejects a mismatched identity or malformed response.

The host fetches and parses the fixed manifest. It stores a digest of the canonical parsed form and a monotonic revision. An unchanged digest is only a liveness update. Presentation text and schemas may change in a later accepted revision.

The API grants attached to an existing tool name are immutable. Reusing the name with a different method or route pattern is an incompatible reinterpretation and must be rejected without replacing the accepted manifest. A materially different authority contract uses a new tool name. Removing a tool does not free its historical name for reinterpretation.

Service identity is also fixed by the operator registry. The manifest's `service.id` must equal that identity; registration cannot select another id or host.

## Invocation

Erik invokes only the fixed service host:

```text
POST /erik/tool-service/tools/<encoded tool name>
```

The body is the validated tool arguments object. The request has these singleton headers:

```http
Authorization: Bearer <short-lived delegated credential>
X-Erik-Tool-Service: <service id>
X-Erik-Tool: <tool name>
X-Erik-Invocation: <stable invocation id>
X-Erik-Deadline: <canonical ISO timestamp>
```

The host derives every identity from the current run. None is a model-facing argument or an unverified invocation header. The opaque credential is bound server-side to the actor, organization, service, tool, invocation, optional conversation, deadline, accepted manifest revision and that tool's API grants.

Before reading service state, dispatching work or making an Erik API request, the service atomically claims that credential at `POST /api/tool-service/invocation/claim`. It repeats the observed service, tool, invocation and deadline headers. Erik derives and returns the authoritative actor, organization, optional conversation, manifest revision and API grants from the credential. A mismatch fails rather than rebinding the credential. An exact claim retry may return the same live context after a lost response; a different tuple, settled invocation, revoked service or expired deadline is refused. This claim is what authenticates service-owned behavior that does not call another Erik route.

The same credential authenticates the service as an ordinary Erik API client:

```http
Authorization: Bearer <short-lived delegated credential>
```

The host derives the ordinary execution context from the credential, checks that the requested method and normalized route match its immutable grant, and then runs the existing route authentication, organization membership, product authorization and scoped-storage rules. A declared route is a ceiling, not a permission grant. Supplying `X-Erik-Org` or identity data on the delegated API request cannot change the credential's context.

The delegated credential is one invocation's interactive authority. It may make the tool's several declared API calls after claim and while that invocation is active, but the host revokes it when the invocation settles and refuses later replay. It also expires at the invocation deadline, is valid only for its registered service and cannot be retained for later background work. Durable schedules require a separate automation identity and lifecycle.

## Results, cancellation and retries

A successful response is an exact JSON object:

```json
{ "result": {} }
```

A non-success response is an exact safe error:

```json
{
  "error": {
    "code": "outcome_unknown",
    "message": "The operation may have completed.",
    "outcome": "unknown"
  }
}
```

`outcome` is `not-started` only when the service knows no effect was dispatched. It is `unknown` after dispatch when cancellation, timeout or transport failure prevents a definitive result. Results are capped at 1 MiB and error messages at 500 characters.

Erik does not automatically retry a v1 invocation. The invocation id is stable for the logical tool call. A mutating service uses it as an idempotency key and stores enough durable state to return the same completed result or reconcile an uncertain outcome. Transport-level registration retries do not authorize repeating tool effects.

The service rejects expired invocations and must combine the inbound HTTP cancellation signal with the remaining deadline for its own work. It must not report a definitive failure after an effect was dispatched when the outcome is unknown.

When `outputSchema` is present, the host validates a successful `result` against the accepted schema before exposing it to the model or an adapter. The service should validate before responding, but service validation never replaces the host check.

## Compatibility with connectors

Connector behavior is unchanged. Tool services use different well-known, registration and invocation paths:

| Contract | Connector | Tool service |
|---|---|---|
| Manifest | `/.well-known/erik-connector.json` | `/.well-known/erik-tool-service.json` |
| Registration | `/api/connector/register` | `/api/tool-service/register` |
| Invocation | `/erik/tools/<tool>` | `/erik/tool-service/tools/<tool>` |

The published package has no connector-runtime dependency. Its compatibility test uses one full reviewed connector-runtime commit only as a development dependency to prove the retained v1/v2 connector fixtures still parse there and remain invalid here. Tool-service code does not define connector credentials, resources, actions, setup, browser routing or connection selection. Existing connector manifests, exact runtime pins and deployments require no change or redeployment.

## Future MCP adapter

The base descriptor maps directly to MCP's stable tool fields: `name`, `title`, `description`, `inputSchema` and optional `outputSchema`. The invocation body maps to MCP tool arguments, and `{ "result": ... }` maps to adapter-owned MCP content or structured content.

An adapter remains transport only. Operator-reviewed manifest revisions stay authoritative; live MCP discovery cannot add or reinterpret accepted tools. Erik's actor, organization, invocation, deadline and API grants remain explicit authorization metadata outside model arguments and outside MCP's authority. MCP libraries and transports are intentionally absent from v1.

Durable automation is another identity kind, not a longer interactive credential. Manifest v1 rejects unknown protocol fields, including any attempted automation declaration. A later manifest version may add an explicit automation contract without changing v1 interpretation; ordinary services need no automation field.

## Development

```bash
n exec 24.15.0 pnpm install --frozen-lockfile
n exec 24.15.0 pnpm verify
n exec 24.15.0 pnpm pack --dry-run --json
```
