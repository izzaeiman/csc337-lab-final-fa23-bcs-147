import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Booking, Slot } from "@/lib/types";

export const slot: Slot = {
  id: 12,
  clinician: "Dr. Ayesha Khan",
  service: "General Check-up",
  location: "Medical Centre, Room 1",
  startTime: "2027-01-11T04:00:00.000Z", // 09:00 on campus
  endTime: "2027-01-11T04:30:00.000Z",
  notes: null,
  status: "available",
  available: true,
};

export const booking: Booking = {
  id: 1,
  status: "confirmed",
  reason: "Old booking",
  createdAt: "2027-01-01T00:00:00.000Z",
  allowedNext: ["completed", "cancelled"],
  resource: { ...slot, id: 3, service: "Counselling Session" },
  student: { id: 6, name: "Student One", regNo: null },
};

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

type Reply = { status?: number; body: unknown };

/** Replace fetch with canned answers. `POST` may return a promise so that a test controls its timing. */
export function mockApi(answers: { slots?: Slot[]; bookings?: () => Reply | Promise<Reply>; post?: () => Promise<Reply> }) {
  const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    const reply: Reply =
      init?.method === "POST"
        ? await answers.post!()
        : url === "/api/resources"
          ? { body: { data: answers.slots ?? [slot], meta: {} } }
          : ((await answers.bookings?.()) ?? { body: { data: [] } });
    const status = reply.status ?? 200;
    return { ok: status < 400, status, json: async () => reply.body } as Response;
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}
