import { z } from "zod";

/** One schema for the form (in the browser) and the Route Handler (on the server). */
export const bookingSchema = z.object({
  resourceId: z.coerce
    .number({ error: "Choose a clinic slot." })
    .int("Choose a clinic slot.")
    .positive("Choose a clinic slot."),
  reason: z
    .string({ error: "Enter the reason for your visit." })
    .trim()
    .min(1, "Enter the reason for your visit.")
    .max(300, "Keep the reason under 300 characters."),
});

export type BookingInput = z.infer<typeof bookingSchema>;

export const statusSchema = z.object({
  status: z.enum(["confirmed", "completed", "cancelled"]),
});

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}
