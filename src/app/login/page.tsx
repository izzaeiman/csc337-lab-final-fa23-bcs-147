import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

/** Only paths inside this site, so a crafted link cannot send the user elsewhere after login. */
function safePath(value: string | string[] | undefined): string | null {
  const path = Array.isArray(value) ? value[0] : value;
  if (!path) return null;
  try {
    const url = new URL(path, "http://site.invalid");
    return path.startsWith("/") && url.host === "site.invalid" ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}

/** SSR: depends on the session and on where the user came from. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const callbackPath = safePath((await searchParams).callbackUrl);
  const user = await getCurrentUser();
  if (user) redirect(user.role === "staff" ? "/staff" : "/dashboard");

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-2 text-4xl">Log in</h1>
      <p className="mb-8 text-muted">Use your campus account to book or manage appointments.</p>
      <LoginForm callbackPath={callbackPath} />
    </div>
  );
}
