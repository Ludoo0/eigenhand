import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";

/**
 * Antworten ohne `Content-Length` (chunked). Norton 360 und womöglich andere Webfilter beschädigen
 * MCP-Antworten mit `Content-Length` (erkannt an `/mcp` oder am Header `MCP-Protocol-Version`); Assistenten
 * auf solchen Rechnern könnten sich sonst nie anmelden.
 */
export const sendChunked: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const body = c.res.body;
  if (!body) return;
  const reader = body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      const { done, value } = await reader.read();
      if (!done) return ctrl.enqueue(value);
      // Erst im nächsten Tick schließen: Bun puffert kurze, sofort beendete Streams und setzt dann doch
      // `Content-Length` (gemessen mit Bun 1.4.4, Test in `mcp.test.ts`).
      await new Promise((r) => setTimeout(r, 0));
      ctrl.close();
    },
    cancel: (reason) => reader.cancel(reason),
  });
  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  c.res = new Response(stream, { status: c.res.status, headers });
};
