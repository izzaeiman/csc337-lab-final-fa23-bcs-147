import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BookingBadge } from "@/components/badges";
import { Forbidden } from "@/components/forbidden";
import { callApi } from "@/lib/api-client";
import { getCorrelationId, getCurrentUser } from "@/lib/current-user";
import { formatDay, formatTime } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { StatusActions } from "./status-actions";

export const metadata: Metadata = { title: "All appointments" };

/** SSR: private data that must be current. */
export const dynamic = "force-dynamic";

export default async function StaffPage() {
  // Second check. The middleware has already looked at the role, but this component is what
  // reads the data, so it does not rely on that: no staff role, no API call.
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/staff");
  if (user.role !== "staff") return <Forbidden />;

  const { data: bookings } = await callApi<{ data: Booking[] }>("/bookings", {
    accessToken: user.accessToken,
    correlationId: await getCorrelationId(),
  });

  return (
    <>
      <h1 className="text-4xl">All appointments</h1>
      <p className="mt-2 mb-8 text-muted">
        Newest first. A status only moves forward: pending, confirmed, completed. Cancelling frees the slot.
      </p>
      {bookings.length === 0 ? (
        <p>No student has booked an appointment yet.</p>
      ) : (
        <div className="overflow-x-auto bg-white" tabIndex={0} role="region" aria-label="Appointments table">
          <table className="w-full min-w-3xl text-left">
            <thead className="border-b-2 border-violet">
              <tr className="*:px-4 *:py-3">
                <th scope="col">When</th>
                <th scope="col">Student</th>
                <th scope="col">Service</th>
                <th scope="col">Status</th>
                <th scope="col">Change status</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map(({ id, resource, student, reason, status, allowedNext }) => (
                <tr key={id} className="border-b border-line align-top *:px-4 *:py-3">
                  <td className="whitespace-nowrap tabular-nums">
                    {formatDay(resource.startTime)}
                    <br />
                    <strong>{formatTime(resource.startTime)}</strong>
                  </td>
                  <td>
                    {student.name}
                    {student.regNo && <span className="block text-sm text-muted">{student.regNo}</span>}
                  </td>
                  <td className="max-w-xs">
                    {resource.service}
                    <span className="block text-sm break-words text-muted">Reason: {reason}</span>
                  </td>
                  <td>
                    <BookingBadge status={status} />
                  </td>
                  <td>
                    <StatusActions bookingId={id} studentName={student.name} next={allowedNext} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
