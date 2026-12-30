import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import { DashboardClient } from "./dashboard-client";

export const metadata: Metadata = { title: "My appointments" };

/** A small server shell that checks the user. The data is loaded by the Client Component. */
export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/dashboard");
  if (user.role === "staff") redirect("/staff"); // staff have no bookings of their own

  const { slot } = await searchParams;
  return (
    <>
      <h1 className="mb-8 text-4xl">My appointments</h1>
      <DashboardClient userId={user.id} initialSlotId={typeof slot === "string" ? slot : ""} />
    </>
  );
}
