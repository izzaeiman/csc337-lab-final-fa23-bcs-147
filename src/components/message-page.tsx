import type { ReactNode } from "react";

/** Shared layout for the 404, 403 and error pages. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-xl py-8">
      <h1 className="mb-4 text-4xl">{title}</h1>
      <div className="space-y-5 text-lg">{children}</div>
    </div>
  );
}
