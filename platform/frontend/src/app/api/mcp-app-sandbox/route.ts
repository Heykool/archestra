import { NextResponse } from "next/server";

/**
 * Sandbox proxy endpoint required by @mcp-ui/client's AppRenderer.
 * Serves a minimal sandbox page that can securely receive postMessage content
 * from MCP App resources rendered in iframes.
 * https://modelcontextprotocol.io/docs/extensions/apps
 */
export async function GET() {
  const sandboxHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' data: blob:; frame-ancestors 'self';" />
  <title>MCP App Sandbox</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
    #root { width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>
    // MCP App sandbox: receive content via postMessage and render it
    window.addEventListener('message', function(event) {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (data && data.type === 'mcp-app-render' && data.html) {
        document.getElementById('root').innerHTML = data.html;
        // Re-execute scripts in the injected HTML
        const scripts = document.getElementById('root').querySelectorAll('script');
        scripts.forEach(function(script) {
          const newScript = document.createElement('script');
          if (script.src) {
            newScript.src = script.src;
          } else {
            newScript.textContent = script.textContent;
          }
          document.head.appendChild(newScript);
        });
      }
    });

    // Notify parent that sandbox is ready
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'mcp-app-sandbox-ready' }, window.location.origin);
    }
  </script>
</body>
</html>`;

  return new NextResponse(sandboxHtml, {
    headers: {
      "Content-Type": "text/html",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy":
        "default-src 'self' 'unsafe-inline' data: blob:; frame-ancestors 'self';",
    },
  });
}
