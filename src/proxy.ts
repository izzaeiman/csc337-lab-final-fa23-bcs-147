/**
 * MIDDLEWARE. Next.js 16 renamed the `middleware.ts` file to `proxy.ts`; it does the same job
 * and `next build` lists it as "Proxy (Middleware)". It has two tasks:
 *
 *   1. Correlation id: read x-correlation-id or create one, pass it on to the page or Route
 *      Handler, and return it in the response header.
 *   2. Access: /dashboard needs a login, /staff needs the staff role.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { CORRELATION_HEADER, resolveCorrelationId } from "@/lib/correlation";
import { requestLogger } from "@/lib/logger";
import { decideAccess, isProtected } from "@/middleware/access";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_HEADER));
  const headers = new Headers(request.headers);
  headers.set(CORRELATION_HEADER, correlationId);

  const token = isProtected(pathname) ? await getToken({ req: request }) : null;
  const access = decideAccess(pathname, token?.role ?? null);

  let response: NextResponse;
  if (access === "login") {
    const login = new URL("/login", request.url);
    login.searchParams.set("callbackUrl", `${pathname}${search}`);
    response = NextResponse.redirect(login);
  } else if (access === "forbidden") {
    response = NextResponse.rewrite(new URL("/forbidden", request.url), { status: 403, request: { headers } });
  } else {
    response = NextResponse.next({ request: { headers } });
  }

  response.headers.set(CORRELATION_HEADER, correlationId);
  requestLogger(correlationId).info({ method: request.method, path: pathname, access }, "request received");
  return response;
}

export const config = {
  // Everything except build assets and files with an extension.
  matcher: ["/((?!_next/|.*\\.[a-z0-9]+$).*)"],
};
