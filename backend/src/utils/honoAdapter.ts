/**
 * Adapter untuk mengkonversi Next.js-style route handlers ke Hono handlers.
 * Memungkinkan reuse kode app/api/ tanpa rewrite.
 */
import type { Context } from "hono";
import { NextRequest, NextResponse } from "next/server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (req: any, ctx: any) => Promise<unknown> | unknown;

interface HandlerModule {
  GET?: RouteHandler;
  POST?: RouteHandler;
  PUT?: RouteHandler;
  PATCH?: RouteHandler;
  DELETE?: RouteHandler;
  HEAD?: RouteHandler;
}

/** Convert Next.js [param] syntax ke Hono :param syntax */
function toHonoPath(nextPath: string): string {
  return nextPath
    .replace(/\[\.\.\.[^\]]+\]/g, "*")
    .replace(/\[([^\]]+)\]/g, ":$1");
}

/** Convert Hono Request ke NextRequest */
function toNextRequest(c: Context): NextRequest {
  const raw = c.req.raw;
  const hasBody =
    raw.method !== "GET" && raw.method !== "HEAD" && raw.body != null;
  const init: RequestInit & { duplex?: "half" } = {
    method: raw.method,
    headers: raw.headers,
    signal: raw.signal,
    ...(hasBody ? { body: raw.body, duplex: "half" as const } : {}),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new NextRequest(raw.url, init as any);
}

/** Convert NextResponse ke Hono-compatible Response */
async function toResponse(result: unknown): Promise<Response> {
  const name = result?.constructor?.name;
  const isResponseLike =
    name === "NextResponse" ||
    result instanceof Response ||
    (name === "Response" &&
      "body" in (result as object) &&
      "status" in (result as object));

  if (isResponseLike) {
    const resp = result as Response;
    const headers = new Headers();
    resp.headers.forEach((value, key) => {
      if (key.toLowerCase() !== "set-cookie") {
        headers.append(key, value);
      }
    });
    const getSetCookie = (
      resp.headers as Headers & { getSetCookie?: () => string[] }
    ).getSetCookie;
    if (typeof getSetCookie === "function") {
      for (const cookie of getSetCookie.call(resp.headers)) {
        headers.append("Set-Cookie", cookie);
      }
    } else {
      const fallbackCookie = resp.headers.get("set-cookie");
      if (fallbackCookie) headers.append("Set-Cookie", fallbackCookie);
    }

    // Teruskan body apa adanya (streaming pass-through untuk SSE).
    return new Response(resp.body, {
      status: resp.status,
      headers,
    });
  }
  return NextResponse.json(result as object, { status: 200 });
}

/**
 * Mount Next.js-style route module ke Hono app.
 * Path otomatis dikonversi dari Next.js [param] ke Hono :param.
 */
export function mountNextRoutes(
  app: {
    on: (
      method: string,
      path: string,
      handler: (c: Context) => Promise<Response>
    ) => void;
  },
  routePath: string,
  module: HandlerModule
): void {
  const honoPath = toHonoPath(routePath);
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;

  for (const method of methods) {
    const handler = module[method];
    if (!handler) continue;

    app.on(method, honoPath, async (c: Context) => {
      try {
        const req = toNextRequest(c);
        const params = Promise.resolve({ ...c.req.param() });
        const result = await handler(req, { params });
        return await toResponse(result);
      } catch (e) {
        console.error(`[adapter] ${method} ${routePath} gagal:`, e);
        return new Response(
          JSON.stringify({ error: "Terjadi kesalahan internal server." }),
          {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }
        );
      }
    });
  }
}
