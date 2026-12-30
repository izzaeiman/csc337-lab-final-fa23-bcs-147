import Link from "next/link";
import type { PageMeta } from "@/lib/types";

export function Pagination({ meta, q }: { meta: PageMeta; q: string }) {
  const { page, totalPages } = meta;
  if (totalPages <= 1) return null;

  const href = (target: number) => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (target > 1) query.set("page", String(target));
    const text = query.toString();
    return text ? `/resources?${text}` : "/resources";
  };
  const step = "flex min-h-11 items-center rounded-sm border border-violet bg-white px-4 font-semibold text-violet hover:bg-violet-tint";

  return (
    <nav aria-label="Pages" className="mt-8 flex flex-wrap items-center gap-4">
      {page > 1 && (
        <Link href={href(page - 1)} rel="prev" className={step}>
          Previous
        </Link>
      )}
      <p className="tabular-nums">
        Page {page} of {totalPages}
      </p>
      {page < totalPages && (
        <Link href={href(page + 1)} rel="next" className={step}>
          Next
        </Link>
      )}
    </nav>
  );
}
