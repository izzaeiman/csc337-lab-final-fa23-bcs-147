import { render, screen } from "@testing-library/react";
import { ResourceCard } from "@/components/resource-card";
import { slot } from "./helpers";

describe("ResourceCard", () => {
  it("shows a free slot as available and links to its page", () => {
    render(<ResourceCard slot={slot} />);

    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByText("09:00")).toBeInTheDocument(); // campus time, not UTC
    expect(screen.getByRole("link", { name: "General Check-up" })).toHaveAttribute("href", "/resources/12");
  });

  it("shows a booked slot as taken", () => {
    render(<ResourceCard slot={{ ...slot, available: false, status: "taken" }} />);

    expect(screen.getByText("Taken")).toBeInTheDocument();
    expect(screen.queryByText("Available")).not.toBeInTheDocument();
  });
});
