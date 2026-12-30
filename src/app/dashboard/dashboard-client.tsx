"use client";

import { BookingForm } from "@/components/booking-form";
import { BookingList } from "@/components/booking-list";

export function DashboardClient({ userId, initialSlotId }: { userId: string; initialSlotId: string }) {
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[22rem_1fr]">
      <BookingForm userId={userId} initialSlotId={initialSlotId} />
      <BookingList userId={userId} />
    </div>
  );
}
