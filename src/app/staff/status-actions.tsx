"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { requestJson } from "@/lib/bookings-client";
import type { Booking, BookingStatus } from "@/lib/types";

const ACTION: Partial<Record<BookingStatus, string>> = {
  confirmed: "Confirm",
  completed: "Complete",
  cancelled: "Cancel",
};

export function StatusActions({
  bookingId,
  studentName,
  next,
}: {
  bookingId: number;
  studentName: string;
  next: BookingStatus[];
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const change = useMutation({
    mutationFn: (status: BookingStatus) =>
      requestJson<Booking>(`/api/staff/bookings/${bookingId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    // Refresh after an error too: it usually means that another person changed it first.
    onSettled: () => startRefresh(() => router.refresh()),
  });

  if (next.length === 0) return <span className="text-muted">Finished</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((status) => (
        <button
          key={status}
          type="button"
          className="button button-plain px-3"
          disabled={change.isPending || refreshing}
          aria-label={`${ACTION[status]} appointment ${bookingId} for ${studentName}`}
          onClick={() => change.mutate(status)}
        >
          {ACTION[status]}
        </button>
      ))}
      {change.isError && (
        <p role="alert" className="w-full text-sm text-alarm">
          {change.error.message}
        </p>
      )}
    </div>
  );
}
