"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BookingInput } from "./booking-schema";
import type { Booking, ErrorBody, Paged, Slot } from "./types";

/** An error answer from our Route Handlers, with the API's own message and status. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = "RequestError";
  }
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  } catch {
    throw new RequestError(0, "You seem to be offline. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as ErrorBody | null)?.error;
    throw new RequestError(response.status, error?.message ?? "Something went wrong. Try again.", error?.details);
  }
  return body as T;
}

/** A booking in the list. `saving` marks one that the API has not accepted yet. */
export type ListedBooking = Booking & { saving?: boolean };

export const bookingsKey = (userId: string) => ["bookings", userId] as const;
export const slotsKey = ["slots"] as const;

export function useBookings(userId: string) {
  return useQuery({
    queryKey: bookingsKey(userId),
    queryFn: async (): Promise<ListedBooking[]> =>
      (await requestJson<{ data: Booking[] }>("/api/bookings")).data,
  });
}

export function useSlots() {
  return useQuery({
    queryKey: slotsKey,
    queryFn: async () => (await requestJson<Paged<Slot>>("/api/resources")).data,
  });
}

/** Create a booking with an optimistic update, and roll it back if the API returns an error. */
export function useCreateBooking(userId: string) {
  const queryClient = useQueryClient();
  const key = bookingsKey(userId);

  return useMutation<Booking, RequestError, { input: BookingInput; slot: Slot }, { previous?: ListedBooking[]; optimisticId: number }>({
    mutationFn: ({ input }) =>
      requestJson<Booking>("/api/bookings", { method: "POST", body: JSON.stringify(input) }),

    // 1. Before the request: show the booking at once and remember the list as it was.
    onMutate: async ({ input, slot }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ListedBooking[]>(key);
      const optimistic: ListedBooking = {
        id: -Date.now(), // real ids are positive
        status: "pending",
        reason: input.reason,
        createdAt: new Date().toISOString(),
        allowedNext: [],
        resource: slot,
        student: { id: Number(userId), name: "", regNo: null },
        saving: true,
      };
      queryClient.setQueryData<ListedBooking[]>(key, [optimistic, ...(previous ?? [])]);
      return { previous, optimisticId: optimistic.id };
    },

    // 2. The API said no (409, 422, network...): put the old list back.
    onError: (_error, _variables, saved) => {
      queryClient.setQueryData(key, saved?.previous);
    },

    // 3. The API said yes: swap the temporary entry for the real one.
    onSuccess: (booking, _variables, saved) => {
      queryClient.setQueryData<ListedBooking[]>(key, (list) =>
        list?.map((item) => (item.id === saved.optimisticId ? booking : item)),
      );
    },

    // 4. Either way, reload the real state. Not awaited: a 409 message must not wait for it.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: slotsKey });
    },
  });
}
