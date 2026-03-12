# Backend review notes

## Fixed
- `platform/backend/src/clients/mcp-client.ts`
  - Fixed MCP Apps resource proxy calls to `fetchSecretsForMcpServer(...)` so they pass the expected positional arguments instead of an invalid object shape.
  - Added minimal synthetic `CommonToolCall` payloads for `resources/list` and `resources/read`, and guarded on `{ error }` results before building transports.
- `platform/backend/src/routes/mcp-gateway.utils.ts`
  - Fixed the `toolsList` mapping bug by using the mapped `tool` object directly, so `_meta`, `description`, and `parameters` are read from the correct scope.

## Sanity check
- Attempted `corepack pnpm --filter @backend type-check`.
- The workspace currently lacks backend dependencies / local binaries (`tsc` not found; pnpm reported missing `node_modules`), so I could not complete a full TypeScript compile check in this environment.
- Reviewed the patched sections for nearby syntax/runtime issues; changes are localized and consistent with existing helper signatures.
