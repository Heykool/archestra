import { NextResponse } from "next/server";

const DEFAULT_SANDBOX_URL = "https://sandbox.mcpui.dev";

/**
 * MCP App sandbox endpoint.
 *
 * Security note: MCP App HTML is untrusted and must not be executed on the
 * Archestra origin. Instead of serving a same-origin page that injects and
 * executes arbitrary HTML/scripts, redirect to a dedicated sandbox origin.
 *
 * This preserves compatibility with @mcp-ui/client while avoiding same-origin
 * XSS against the main app.
 */
export async function GET() {
  const configuredSandboxUrl =
    process.env.MCP_UI_SANDBOX_URL?.trim() || DEFAULT_SANDBOX_URL;

  return NextResponse.redirect(configuredSandboxUrl, {
    status: 307,
    headers: {
      "Cache-Control": "no-store",
      Vary: "Accept",
      "Referrer-Policy": "no-referrer",
    },
  });
}
