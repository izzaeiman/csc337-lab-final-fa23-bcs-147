/** @jest-environment node */
import { GET as getBookings } from "@/app/api/bookings/route";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getStaffBookings } from "@/app/api/staff/bookings/route";
import { getCurrentUser } from "@/lib/current-user";
import { decideAccess } from "@/middleware/access";

jest.mock("@/lib/current-user", () => ({ getCurrentUser: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

const loggedInAs = (role: "student" | "staff" | null) =>
  jest.mocked(getCurrentUser).mockResolvedValue(role && { id: "6", name: "Test", role, accessToken: "token" });

const request = (path: string) =>
  new Request(`http://localhost${path}`, { headers: { "x-correlation-id": "exam-test" } });
const segment = { params: Promise.resolve({}) };

beforeEach(() => {
  process.env.API_BASE_URL = "http://api.test/api/v1";
  global.fetch = jest.fn(async () => Response.json({ data: [] }));
});

describe("Route Handlers", () => {
  it("GET /api/bookings: 401 without a session, 200 for a student", async () => {
    loggedInAs(null);
    expect((await getBookings(request("/api/bookings"), segment)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();

    loggedInAs("student");
    const response = await getBookings(request("/api/bookings"), segment);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-correlation-id")).toBe("exam-test");
  });

  it("GET /api/staff/bookings: checks the role itself, 403 for a student and 200 for staff", async () => {
    loggedInAs("student");
    expect((await getStaffBookings(request("/api/staff/bookings"), segment)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();

    loggedInAs("staff");
    expect((await getStaffBookings(request("/api/staff/bookings"), segment)).status).toBe(200);
  });

  it("GET /api/health: 200 when the API is up, 503 when it is down", async () => {
    const up = await getHealth(request("/api/health"), segment);
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({
      status: "healthy",
      uptime: expect.any(Number),
      timestamp: expect.any(String),
      dependencies: { api: "up" },
    });

    global.fetch = jest.fn().mockRejectedValue(new Error("connect ECONNREFUSED"));
    const down = await getHealth(request("/api/health"), segment);
    expect(down.status).toBe(503);
    expect(await down.json()).toMatchObject({ status: "unhealthy", dependencies: { api: "down" } });
  });
});

describe("Middleware access rules", () => {
  it.each([
    ["/", null, "allow"],
    ["/dashboard", null, "login"],
    ["/dashboard", "student", "allow"],
    ["/staff", null, "login"],
    ["/staff", "student", "forbidden"],
    ["/staff", "staff", "allow"],
  ] as const)("%s as %s: %s", (path, role, expected) => {
    expect(decideAccess(path, role)).toBe(expected);
  });
});
