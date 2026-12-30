"use client";

import Link from "next/link";
import { useBookings } from "@/lib/bookings-client";
import { BookingBadge } from "./badges";
import { Slip } from "./slip";

export function BookingList({ userId }: { userId: string }) {
  const { data: bookings, isPending, isError, error, refetch, isFetching } = useBookings(userId);

  return (
    <section aria-labelledby="bookings-title">
      <h2 id="bookings-title" className="mb-4 text-2xl">
        Your bookings
      </h2>

      {isPending && (
        <div role="status">
          <p className="mb-3 text-muted">Loading your bookings…</p>
          <div aria-hidden className="space-y-4">
            <div className="h-32 animate-pulse bg-white" />
            <div className="h-32 animate-pulse bg-white" />
          </div>
        </div>
      )}

      {isError && (
        <div role="alert" className="border-l-4 border-alarm bg-alarm-tint px-5 py-4">
          <p className="font-semibold">Your bookings could not be loaded</p>
          <p className="mb-3">{error.message}</p>
          <button type="button" className="button button-plain" disabled={isFetching} onClick={() => refetch()}>
            {isFetching ? "Trying again…" : "Try again"}
          </button>
        </div>
      )}

      {bookings?.length === 0 && (
        <p>
          You have no appointments yet. Book one with the form, or{" "}
          <Link href="/resources" className="link">
            browse the clinic slots
          </Link>
          .
        </p>
      )}

      {bookings && bookings.length > 0 && (
        <ul className="space-y-4" aria-label="Your bookings">
          {bookings.map(({ id, resource, reason, status, saving }) => (
            <li key={id} aria-busy={saving} className={saving ? "opacity-70" : undefined}>
              <Slip start={resource.startTime} end={resource.endTime}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <h3 className="text-lg leading-snug">{resource.service}</h3>
                  {saving ? <span className="text-sm font-semibold">Saving…</span> : <BookingBadge status={status} />}
                </div>
                <p>{resource.clinician}</p>
                <p className="text-sm text-muted">{resource.location}</p>
                <p className="mt-2 break-words">Reason: {reason}</p>
              </Slip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
