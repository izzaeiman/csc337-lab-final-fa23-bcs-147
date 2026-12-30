import { revalidatePath } from "next/cache";
import { ApiError, callApi } from "@/lib/api-client";
import { bookingSchema, fieldErrors } from "@/lib/booking-schema";
import { errorResponse, requireRole, route } from "@/lib/route-handler";
import type { Booking } from "@/lib/types";

/** The logged-in student's bookings. */
export const GET = route(async (_request, { correlationId }) => {
  const user = await requireRole("student");
  if (user instanceof Response) return user;

  const bookings = await callApi<{ data: Booking[] }>("/bookings/mine", {
    accessToken: user.accessToken,
    correlationId,
  });
  return Response.json(bookings);
});

/** Create a booking. A 409 or 422 from the API goes back to the form unchanged. */
export const POST = route(async (request, { correlationId, log }) => {
  const user = await requireRole("student");
  if (user instanceof Response) return user;

  const parsed = bookingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(422, "VALIDATION_ERROR", "Some fields need attention.", fieldErrors(parsed.error));
  }

  const slotPage = `/resources/${parsed.data.resourceId}`;
  try {
    const booking = await callApi<Booking>("/bookings", {
      method: "POST",
      body: parsed.data,
      accessToken: user.accessToken,
      correlationId,
    });
    revalidatePath(slotPage); // the cached page still says "Available"
    log.info({ bookingId: booking.id, slotId: parsed.data.resourceId, userId: user.id }, "booking created");
    return Response.json(booking, { status: 201 });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      revalidatePath(slotPage); // the student saw an outdated page, so refresh it
      log.warn({ slotId: parsed.data.resourceId, userId: user.id }, "booking rejected: slot taken");
    }
    throw error;
  }
});
