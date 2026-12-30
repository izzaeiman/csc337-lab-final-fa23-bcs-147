import type { ReactNode } from "react";
import { formatDay, formatTime } from "@/lib/format";

/** The appointment slip used for slots and bookings: time on the stub, details beside it. */
export function Slip({ start, end, children }: { start: string; end: string; children: ReactNode }) {
  return (
    <div className="slip h-full">
      <div className="slip-stub">
        <p className="text-sm text-muted">{formatDay(start)}</p>
        <p className="text-2xl leading-tight font-bold tabular-nums">{formatTime(start)}</p>
        <p className="text-sm text-muted tabular-nums">to {formatTime(end)}</p>
      </div>
      <div className="min-w-0 px-5 py-4">{children}</div>
    </div>
  );
}
