import { callApi } from "@/lib/api-client";
import { requireRole, route } from "@/lib/route-handler";
import type { Booking } from "@/lib/types";

/** Staff data. The role is checked here, on the server, whatever the middleware did. */
export const GET = route(async (_request, { correlationId }) => {
  const user = await requireRole("staff");
  if (user instanceof Response) return user;

  const bookings = await callApi<{ data: Booking[] }>("/bookings", {
    accessToken: user.accessToken,
    correlationId,
  });
  return Response.json(bookings);
});
