# Sandbox XSS mitigation

## What changed
- Replaced the local `/api/mcp-app-sandbox` HTML response with a `307` redirect to a dedicated sandbox origin (`https://sandbox.mcpui.dev` by default).
- Added `MCP_UI_SANDBOX_URL` support so the sandbox origin can be self-hosted/configured later without changing code.
- Disabled caching for the redirect response.

## Why
The previous implementation served a same-origin HTML page that:
- accepted `postMessage` data,
- assigned untrusted HTML with `innerHTML`, and
- re-executed embedded scripts.

That meant an untrusted MCP App could execute script in a same-origin context, which is a direct XSS / origin-isolation break.

## Residual risk
- This mitigation depends on a separate sandbox origin remaining correctly isolated and trusted.
- The strongest long-term fix is to self-host the sandbox on a dedicated origin under Archestra control (or otherwise ensure iframe sandboxing does not grant same-origin access to untrusted app content).
- If the configured sandbox URL is changed, it must still be a separate origin dedicated to untrusted MCP App execution.
