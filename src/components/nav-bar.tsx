import Link from "next/link";
import { NavLinks } from "./nav-links";

export function NavBar() {
  return (
    <header className="bg-violet text-white [&_:focus-visible]:outline-white">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:px-6"
      >
        <Link href="/" className="mr-auto py-2 text-lg font-bold">
          Campus Clinic
        </Link>
        <NavLinks />
      </nav>
    </header>
  );
}
