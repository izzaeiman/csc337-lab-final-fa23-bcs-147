import type { BookingStatus, SlotStatus } from "@/lib/types";

const base = "inline-block rounded-sm px-2 py-0.5 text-sm font-semibold";

const SLOT = {
  available: ["Available", "bg-scrub-tint text-scrub"],
  taken: ["Taken", "bg-iodine-tint text-iodine"],
  closed: ["Closed", "bg-ward text-muted"],
} satisfies Record<SlotStatus, [string, string]>;

const BOOKING = {
  pending: ["Pending", "bg-iodine-tint text-iodine"],
  confirmed: ["Confirmed", "bg-violet-tint text-violet"],
  completed: ["Completed", "bg-scrub-tint text-scrub"],
  cancelled: ["Cancelled", "bg-ward text-muted"],
} satisfies Record<BookingStatus, [string, string]>;

export function SlotBadge({ status }: { status: SlotStatus }) {
  const [label, colour] = SLOT[status];
  return <span className={`${base} ${colour}`}>{label}</span>;
}

export function BookingBadge({ status }: { status: BookingStatus }) {
  const [label, colour] = BOOKING[status];
  return <span className={`${base} ${colour}`}>{label}</span>;
}
