"use client";

import { getSession, signIn } from "next-auth/react";
import { useState, type FormEvent } from "react";

export function LoginForm({ callbackPath }: { callbackPath: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username")).trim();
    const password = String(form.get("password"));
    if (!username || !password) {
      setError("Enter your username and password.");
      return;
    }

    setBusy(true);
    setError(null);
    const result = await signIn("credentials", { username, password, redirect: false }).catch(() => undefined);
    if (result?.ok && !result.error) {
      const session = await getSession();
      // A full page load, not router.push(): the router may have prefetched /dashboard while the
      // user was logged out, and would replay the cached redirect back to this page.
      window.location.assign(callbackPath ?? (session?.user.role === "staff" ? "/staff" : "/dashboard"));
      return;
    }
    setBusy(false);
    setError(
      result?.error === "CredentialsSignin"
        ? "The username or password is incorrect."
        : "The booking service is not responding. Try again in a minute.",
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div>
        <label htmlFor="username" className="mb-1 block font-semibold">
          Username
        </label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" className="field" />
      </div>
      <div>
        <label htmlFor="password" className="mb-1 block font-semibold">
          Password
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" className="field" />
      </div>
      {error && (
        <p role="alert" className="border-l-4 border-alarm bg-alarm-tint px-4 py-3">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="button w-full">
        {busy ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
}
