import Link from "next/link";
import { BookingBadge } from "@/components/badges";
import { Slip } from "@/components/slip";
import type { BookingStatus } from "@/lib/types";

/** SSG: the same for everyone and free of data, so it is built once at deploy time. */
export const dynamic = "force-static";

const EXAMPLE = { start: "2027-01-11T04:00:00.000Z", end: "2027-01-11T04:30:00.000Z" };

const STEPS: { status: BookingStatus; text: string }[] = [
  { status: "pending", text: "You book a free slot. Nobody else can take it now." },
  { status: "confirmed", text: "Clinic staff check your request and confirm it." },
  { status: "completed", text: "You are seen at the time on your slip." },
];

export default function HomePage() {
  return (
    <div className="grid items-start gap-12 md:grid-cols-[1.1fr_1fr]">
      <section>
        <h1 className="text-5xl leading-[1.05] sm:text-6xl">Book your campus clinic visit</h1>
        <p className="mt-6 max-w-md text-lg">
          See when a doctor, counsellor or nurse is free this week, pick a time, and follow your appointment
          until you are seen.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/resources" className="button">
            Find a clinic slot
          </Link>
          <Link href="/dashboard" className="button button-plain">
            My appointments
          </Link>
        </div>
        <p className="mt-6 text-muted">
          Clinic staff can{" "}
          <Link href="/staff" className="link">
            manage all appointments
          </Link>
          .
        </p>
      </section>

      <section aria-labelledby="how">
        <h2 id="how" className="mb-4 text-xl">
          What happens to your booking
        </h2>
        <ol className="space-y-3">
          {STEPS.map(({ status, text }) => (
            <li key={status}>
              <Slip start={EXAMPLE.start} end={EXAMPLE.end}>
                <BookingBadge status={status} />
                <p className="mt-2">{text}</p>
              </Slip>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
