import "server-only";
import { ApiError, callApi } from "./api-client";
import type { Paged, Slot } from "./types";

export const PAGE_SIZE = 9;
export const SLOT_REVALIDATE_SECONDS = 60;

/** Fresh on every request. Used by the SSR list page and the booking form's slot menu. */
export function listSlots(
  { page, limit = PAGE_SIZE, q }: { page: number; limit?: number; q?: string },
  correlationId: string,
) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q) query.set("q", q);
  return callApi<Paged<Slot>>(`/resources?${query}`, { correlationId });
}

/** Cached for the ISR page. Returns null when the API says the slot does not exist. */
export async function getSlot(id: string, correlationId: string): Promise<Slot | null> {
  if (!/^\d{1,9}$/.test(id)) return null;
  try {
    return await callApi<Slot>(`/resources/${id}`, {
      correlationId,
      revalidate: SLOT_REVALIDATE_SECONDS,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
