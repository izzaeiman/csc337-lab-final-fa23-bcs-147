import "server-only";
import type { NextRequest } from "next/server";
import { cookies, headers } from "next/headers";
import { getToken } from "next-auth/jwt";
import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";
import type { Role } from "./types";

export interface CurrentUser {
  id: string;
  name: string;
  role: Role;
  accessToken: string;
}

/** Read and decrypt the session cookie on the server. Null when nobody is logged in. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const token = await getToken({
    req: {
      cookies: Object.fromEntries(cookieStore.getAll().map((c) => [c.name, c.value])),
      headers: headerStore,
    } as unknown as NextRequest,
  });
  if (!token?.accessToken || !token.sub) return null;
  return { id: token.sub, name: token.name ?? "", role: token.role, accessToken: token.accessToken };
}

/** The id that the middleware put on this request. For dynamic Server Components. */
export async function getCorrelationId(): Promise<string> {
  return resolveCorrelationId((await headers()).get(CORRELATION_HEADER));
}
