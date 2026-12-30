import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Pagination } from "@/components/pagination";
import { ResourceCard } from "@/components/resource-card";
import { getCorrelationId } from "@/lib/current-user";
import { listSlots } from "@/lib/resources";

export const metadata: Metadata = { title: "Clinic slots" };

/** SSR: rendered on every request and never cached, because availability changes at any time. */
export const dynamic = "force-dynamic";

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function ResourcesPage({ searchParams }: PageProps<"/resources">) {
  const params = await searchParams;
  const q = (first(params.q) ?? "").trim().slice(0, 100);
  const requested = Number(first(params.page));
  const page = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 9999) : 1;

  const { data: slots, meta } = await listSlots({ page, q }, await getCorrelationId());

  return (
    <>
      <h1 className="text-4xl">Clinic slots</h1>
      <p className="mt-2 text-muted">Every slot in the next seven days, soonest first. Times are campus time.</p>

      <Form action="/resources" role="search" className="my-8 flex max-w-xl flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="q" className="mb-1 block font-semibold">
            Search by service, clinician or room
          </label>
          <input id="q" name="q" type="search" defaultValue={q} key={q} maxLength={100} className="field" />
        </div>
        <button type="submit" className="button">
          Search
        </button>
      </Form>

      {slots.length > 0 ? (
        <>
          <p className="mb-4" role="status">
            {meta.total} {meta.total === 1 ? "slot" : "slots"}
            {q && ` matching “${q}”`}
          </p>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {slots.map((slot) => (
              <li key={slot.id}>
                <ResourceCard slot={slot} />
              </li>
            ))}
          </ul>
          <Pagination meta={meta} q={q} />
        </>
      ) : (
        <p role="status">
          {q ? `No slots match “${q}”.` : "There are no slots on this page."}{" "}
          <Link href="/resources" className="link">
            Show all slots
          </Link>
        </p>
      )}
    </>
  );
}
