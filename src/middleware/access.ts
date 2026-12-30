import type { Role } from "@/lib/types";

export type AccessDecision = "allow" | "login" | "forbidden";

const inSection = (pathname: string, section: string) =>
  pathname === section || pathname.startsWith(`${section}/`);

export const isProtected = (pathname: string) =>
  inSection(pathname, "/dashboard") || inSection(pathname, "/staff");

/** /dashboard needs a login. /staff needs a login with the staff role. */
export function decideAccess(pathname: string, role: Role | null): AccessDecision {
  if (!isProtected(pathname)) return "allow";
  if (!role) return "login";
  if (inSection(pathname, "/staff") && role !== "staff") return "forbidden";
  return "allow";
}
