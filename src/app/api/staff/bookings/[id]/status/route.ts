import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";
import { statusSchema } from "@/lib/booking-schema";
import { errorResponse, requireRole, route } from "@/lib/route-handler";
import type { Booking } from "@/lib/types";

/** Move a booking forward. The role is checked again here; the API enforces the order. */
export const PATCH = route<{ id: string }>(async (request, { params, correlationId, log }) => {
  const user = await requireRole("staff");
  if (user instanceof Response) return user;

  if (!/^\d{1,9}$/.test(params.id)) return errorResponse(404, "NOT_FOUND", "Booking not found.");
  const parsed = statusSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(422, "VALIDATION_ERROR", "Status must be confirmed, completed or cancelled.");
  }

  const booking = await callApi<Booking>(`/bookings/${params.id}/status`, {
    method: "PATCH",
    body: parsed.data,
    accessToken: user.accessToken,
    correlationId,
  });
  if (booking.status === "cancelled") revalidatePath(`/resources/${booking.resource.id}`);
  log.info({ bookingId: booking.id, status: booking.status, userId: user.id }, "booking status changed");
  return Response.json(booking);
});
