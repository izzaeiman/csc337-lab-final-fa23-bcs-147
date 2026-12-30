import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BookingForm } from "@/components/booking-form";
import { mockApi, renderWithQuery, slot } from "./helpers";

describe("BookingForm", () => {
  it("shows a validation message for each empty field and sends nothing", async () => {
    const fetchMock = mockApi({});
    renderWithQuery(<BookingForm userId="6" />);
    await screen.findByRole("option", { name: /General Check-up/ });

    await userEvent.click(screen.getByRole("button", { name: "Book appointment" }));

    expect(screen.getByLabelText("Clinic slot")).toHaveAccessibleDescription("Choose a clinic slot.");
    expect(screen.getByLabelText("Reason for your visit")).toHaveAccessibleDescription(
      "Enter the reason for your visit.",
    );
    expect(screen.getByLabelText("Reason for your visit")).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/bookings", expect.anything());
  });

  it("shows the API's own message next to the form when the slot is taken (409)", async () => {
    mockApi({
      post: async () => ({
        status: 409,
        body: { error: { code: "SLOT_TAKEN", message: "Slot already taken" } },
      }),
    });
    renderWithQuery(<BookingForm userId="6" initialSlotId={String(slot.id)} />);
    await screen.findByRole("option", { name: /General Check-up/ });

    await userEvent.type(screen.getByLabelText("Reason for your visit"), "Fever");
    await userEvent.click(screen.getByRole("button", { name: "Book appointment" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Slot already taken");
    await waitFor(() => expect(screen.getByRole("button", { name: "Book appointment" })).toBeEnabled());
    expect(screen.getByLabelText("Reason for your visit")).toHaveValue("Fever"); // nothing to type again
  });
});
