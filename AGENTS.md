# Agent Instructions

This repository owns the public protocol shared by Erik and independently deployed tool services.

Keep the package protocol-only. It may define types, parsers, canonicalization, transport envelopes and contract fixtures. Product authorization, registry storage, service deployment, HTTP frameworks and capability-specific behavior belong elsewhere.

The protocol is a sibling of `connector-runtime`, not its successor. Never change connector manifests, endpoints or lifecycle semantics here. Consumers pin a full reviewed Git commit and use committed `dist/` output.

Use Node 24.15 and pnpm. Run `n exec 24.15.0 pnpm verify` before committing.
