"use client";

import { useState, type FormEvent } from "react";
import { bookingSchema, fieldErrors } from "@/lib/booking-schema";
import { useCreateBooking, useSlots } from "@/lib/bookings-client";
import { formatDay, formatTime } from "@/lib/format";
import type { Slot } from "@/lib/types";

const slotLabel = (slot: Slot) =>
  `${formatDay(slot.startTime)}, ${formatTime(slot.startTime)}: ${slot.service}`;

export function BookingForm({ userId, initialSlotId = "" }: { userId: string; initialSlotId?: string }) {
  const slots = useSlots();
  const createBooking = useCreateBooking(userId);
  const [slotId, setSlotId] = useState(initialSlotId);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const available = slots.data?.filter((slot) => slot.available) ?? [];
  const taken = slots.data?.filter((slot) => !slot.available) ?? [];

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    createBooking.reset();

    const parsed = bookingSchema.safeParse({ resourceId: slotId, reason });
    const slot = slots.data?.find((s) => String(s.id) === slotId);
    if (!parsed.success || !slot) {
      setErrors(parsed.success ? { resourceId: "Choose a clinic slot." } : fieldErrors(parsed.error));
      return;
    }

    setErrors({});
    createBooking.mutate(
      { input: parsed.data, slot },
      {
        onSuccess: () => {
          setSlotId("");
          setReason("");
        },
        onError: (error) => setErrors(error.details),
      },
    );
  }

  const failure = createBooking.error;

  return (
    <section aria-labelledby="form-title" className="border-t-4 border-violet bg-white p-6">
      <h2 id="form-title" className="mb-5 text-2xl">
        Book an appointment
      </h2>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label htmlFor="slot" className="mb-1 block font-semibold">
            Clinic slot
          </label>
          <select
            id="slot"
            className="field"
            value={slots.data ? slotId : ""}
            onChange={(event) => setSlotId(event.target.value)}
            disabled={slots.isPending}
            aria-invalid={Boolean(errors.resourceId)}
            aria-describedby={errors.resourceId ? "slot-error" : undefined}
          >
            <option value="">{slots.isPending ? "Loading slots…" : "Choose a slot"}</option>
            <optgroup label="Available">
              {available.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slotLabel(slot)}
                </option>
              ))}
            </optgroup>
            {/* Still selectable: this list can be out of date, and only the API knows for certain. */}
            {taken.length > 0 && (
              <optgroup label="Taken when last checked">
                {taken.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slotLabel(slot)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {errors.resourceId && (
            <p id="slot-error" className="mt-1 font-semibold text-alarm">
              {errors.resourceId}
            </p>
          )}
          {slots.isError && (
            <p role="alert" className="mt-1 text-alarm">
              The slots could not be loaded.{" "}
              <button type="button" className="link cursor-pointer" onClick={() => slots.refetch()}>
                Try again
              </button>
            </p>
          )}
        </div>

        <div>
          <label htmlFor="reason" className="mb-1 block font-semibold">
            Reason for your visit
          </label>
          <textarea
            id="reason"
            rows={3}
            className="field"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? "reason-error" : undefined}
          />
          {errors.reason && (
            <p id="reason-error" className="mt-1 font-semibold text-alarm">
              {errors.reason}
            </p>
          )}
        </div>

        {failure && (
          <div role="alert" className="border-l-4 border-alarm bg-alarm-tint px-4 py-3">
            <p className="text-lg font-bold">{failure.message}</p>
            <p>
              {failure.status === 409
                ? "Your booking was not saved. Choose another slot and try again."
                : "Your booking was not saved."}
            </p>
          </div>
        )}
        {createBooking.isSuccess && (
          <p role="status" className="border-l-4 border-scrub bg-scrub-tint px-4 py-3">
            Appointment booked. Clinic staff will confirm it.
          </p>
        )}

        <button type="submit" className="button w-full" disabled={createBooking.isPending}>
          {createBooking.isPending ? "Booking…" : "Book appointment"}
        </button>
      </form>
    </section>
  );
}
