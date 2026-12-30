import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SlotBadge } from "@/components/badges";
import { formatLongDay, formatTime } from "@/lib/format";
import { getSlot, listSlots } from "@/lib/resources";

/**
 * ISR: the page is static and is rebuilt at most once every 60 seconds. When a booking is made
 * here, /api/bookings also calls revalidatePath(), so the page changes at once.
 */
export const revalidate = 60;

/** Build the first page of slots at deploy time. The others are built on their first visit. */
export async function generateStaticParams() {
  try {
    const { data } = await listSlots({ page: 1 }, "build");
    return data.map((slot) => ({ id: String(slot.id) }));
  } catch {
    return []; // the API was not reachable during the build
  }
}

export async function generateMetadata({ params }: PageProps<"/resources/[id]">): Promise<Metadata> {
  const slot = await getSlot((await params).id, "isr");
  return { title: slot ? `${slot.service} with ${slot.clinician}` : "Slot not found" };
}

export default async function ResourcePage({ params }: PageProps<"/resources/[id]">) {
  const slot = await getSlot((await params).id, "isr");
  if (!slot) notFound();

  const facts = [
    ["Clinician", slot.clinician],
    ["Date", formatLongDay(slot.startTime)],
    ["Time", `${formatTime(slot.startTime)} to ${formatTime(slot.endTime)}`],
    ["Where", slot.location],
    ...(slot.notes ? [["Please note", slot.notes]] : []),
  ];

  return (
    <article className="max-w-2xl">
      <Link href="/resources" className="link">
        All clinic slots
      </Link>
      <h1 className="mt-6 mb-3 text-4xl">{slot.service}</h1>
      <SlotBadge status={slot.status} />

      <dl className="my-8 grid gap-x-8 gap-y-4 border-y border-line bg-white p-6 sm:grid-cols-[8rem_1fr]">
        {facts.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted">{term}</dt>
            <dd className="font-semibold max-sm:-mt-3">{value}</dd>
          </div>
        ))}
      </dl>

      {slot.available ? (
        <Link href={`/dashboard?slot=${slot.id}`} className="button">
          Book this slot
        </Link>
      ) : (
        <p>
          This slot can no longer be booked.{" "}
          <Link href="/resources" className="link">
            Choose another slot
          </Link>
        </p>
      )}
      <p className="mt-6 text-sm text-muted">
        Checked at {formatTime(new Date().toISOString())}. This page updates at most once a minute.
      </p>
    </article>
  );
}
