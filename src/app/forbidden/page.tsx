import type { Metadata } from "next";
import { Forbidden } from "@/components/forbidden";

export const metadata: Metadata = { title: "Staff only" };

/** SSG. The middleware shows this page, with status 403, to a student who opens /staff. */
export const dynamic = "force-static";

export default function ForbiddenPage() {
  return <Forbidden />;
}
