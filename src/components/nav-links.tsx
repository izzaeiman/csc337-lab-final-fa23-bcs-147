"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";

/**
 * A Client Component, because it needs the session. If the shared layout read the session on
 * the server instead, no page could be static.
 */
export function NavLinks() {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const role = session?.user.role;

  const links = [
    { href: "/resources", label: "Clinic slots" },
    ...(role === "staff"
      ? [{ href: "/staff", label: "All appointments" }]
      : [{ href: "/dashboard", label: "My appointments" }]),
  ];
  const style = "flex min-h-11 items-center underline-offset-8 hover:underline aria-[current=page]:underline aria-[current=page]:decoration-2";

  return (
    <div className="flex flex-wrap items-center gap-x-6">
      {links.map(({ href, label }) => (
        <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={style}>
          {label}
        </Link>
      ))}
      {session ? (
        <button type="button" onClick={() => signOut({ callbackUrl: "/" })} className={`${style} cursor-pointer`}>
          Log out {session.user.name}
        </button>
      ) : (
        <Link href="/login" className={`${style} ${status === "loading" ? "invisible" : ""}`}>
          Log in
        </Link>
      )}
    </div>
  );
}
