import Link from "next/link";
import type { Slot } from "@/lib/types";
import { SlotBadge } from "./badges";
import { Slip } from "./slip";

/** One clinic slot in the list. */
export function ResourceCard({ slot }: { slot: Slot }) {
  return (
    <article className="relative h-full">
      <Slip start={slot.startTime} end={slot.endTime}>
        <h2 className="text-lg leading-snug">
          <Link
            href={`/resources/${slot.id}`}
            className="underline-offset-4 before:absolute before:inset-0 hover:underline"
          >
            {slot.service}
          </Link>
        </h2>
        <p>{slot.clinician}</p>
        <p className="mb-3 text-sm text-muted">{slot.location}</p>
        <SlotBadge status={slot.status} />
      </Slip>
    </article>
  );
}
