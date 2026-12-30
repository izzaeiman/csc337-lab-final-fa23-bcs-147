import { listSlots } from "@/lib/resources";
import { route } from "@/lib/route-handler";

/** Slots for the menu in the booking form. Public, like the API route behind it. */
export const GET = route(async (_request, { correlationId }) =>
  Response.json(await listSlots({ page: 1, limit: 50 }, correlationId)),
);
