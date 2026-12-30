/** Variant 3: resource A is a clinic slot, booking B is an appointment. */
export type Role = "student" | "staff";

export type SlotStatus = "available" | "taken" | "closed";

export interface Slot {
  id: number;
  clinician: string;
  service: string;
  location: string;
  startTime: string;
  endTime: string;
  notes: string | null;
  status: SlotStatus;
  available: boolean;
}

export type SlotSummary = Pick<
  Slot,
  "id" | "clinician" | "service" | "location" | "startTime" | "endTime"
>;

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";

export interface Booking {
  id: number;
  status: BookingStatus;
  reason: string;
  createdAt: string;
  allowedNext: BookingStatus[];
  resource: SlotSummary;
  student: { id: number; name: string; regNo: string | null };
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paged<T> {
  data: T[];
  meta: PageMeta;
}

/** The error body used by the API and by this app's own Route Handlers. */
export interface ErrorBody {
  error: { code: string; message: string; details?: Record<string, string> };
}
