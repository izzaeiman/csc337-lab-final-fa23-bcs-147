import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DashboardClient } from "@/app/dashboard/dashboard-client";
import { booking, mockApi, renderWithQuery, slot } from "./helpers";

describe("Dashboard", () => {
  it("adds the booking to the list at once and rolls it back when the API returns 409", async () => {
    let answer: (reply: { status: number; body: unknown }) => void = () => {};
    // Only the first load is answered. A later refetch would also repair the list, and the test
    // must prove that the rollback did it.
    let loads = 0;
    mockApi({
      bookings: () => (loads++ === 0 ? { body: { data: [booking] } } : new Promise(() => {})),
      post: () => new Promise((resolve) => (answer = resolve)),
    });
    renderWithQuery(<DashboardClient userId="6" initialSlotId={String(slot.id)} />);
    const list = await screen.findByRole("list", { name: "Your bookings" });
    await screen.findByRole("option", { name: /General Check-up/ });

    await userEvent.type(screen.getByLabelText("Reason for your visit"), "New booking");
    await userEvent.click(screen.getByRole("button", { name: "Book appointment" }));

    // The API has not answered yet, and the booking is already first in the list.
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2));
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("New booking");
    expect(within(list).getByText("Saving…")).toBeInTheDocument();

    answer({ status: 409, body: { error: { code: "SLOT_TAKEN", message: "Slot already taken" } } });

    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(1));
    expect(within(list).getByText("Reason: Old booking")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Slot already taken");
  });

  it("shows a loading state, then an error state with a way to try again", async () => {
    mockApi({
      bookings: () => ({ status: 502, body: { error: { code: "X", message: "The booking service is not responding." } } }),
    });
    renderWithQuery(<DashboardClient userId="6" initialSlotId="" />);

    expect(screen.getByText("Loading your bookings…")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("The booking service is not responding.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
