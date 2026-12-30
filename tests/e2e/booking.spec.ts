import { expect, test } from "@playwright/test";

test("student1 logs in, books a clinic slot, and sees it in the list", async ({ page }) => {
  const reason = `Sore throat ${Date.now()}`;

  // Logged out, so the middleware sends us to the login page.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fdashboard/);
  await page.getByLabel("Username").fill("student1");
  await page.getByLabel("Password").fill("pass1234");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "My appointments" })).toBeVisible();

  // Book the first free slot.
  const menu = page.getByLabel("Clinic slot");
  const firstFree = menu.locator('optgroup[label="Available"] option').first();
  const slotId = await firstFree.getAttribute("value");
  await menu.selectOption(slotId);
  await page.getByLabel("Reason for your visit").fill(reason);
  await page.getByRole("button", { name: "Book appointment" }).click();

  // It is in the list, the API accepted it, and it is still there after a reload.
  const item = page.getByRole("list", { name: "Your bookings" }).getByRole("listitem").filter({ hasText: reason });
  await expect(item).toContainText("Pending");
  await expect(page.getByText("Appointment booked.")).toBeVisible();
  await page.reload();
  await expect(item).toContainText("Pending");

  // Booking the same slot again: the API's 409 message, and no second entry.
  await menu.selectOption(slotId);
  await page.getByLabel("Reason for your visit").fill("Second try");
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Slot already taken" })).toBeVisible();
  await expect(page.getByText("Reason: Second try")).toHaveCount(0);

  // The footer names the student, and a student cannot open the staff page.
  await expect(page.getByRole("contentinfo")).toContainText("FA23-BCS-147");
  const staff = await page.goto("/staff");
  expect(staff?.status()).toBe(403);
});
