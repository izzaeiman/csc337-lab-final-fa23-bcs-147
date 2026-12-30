import { callApi } from "@/lib/api-client";
import { route } from "@/lib/route-handler";

export const dynamic = "force-dynamic";

/** 200 when the booking API answers, 503 when it does not. */
export const GET = route(async (_request, { correlationId }) => {
  let api: "up" | "down" = "up";
  try {
    // A real read, so "up" means the API and its database both work.
    await callApi("/resources?limit=1", { correlationId, timeoutMs: 8_000 });
  } catch {
    api = "down"; // callApi has already logged the reason
  }

  const healthy = api === "up";
  return Response.json(
    {
      status: healthy ? "healthy" : "unhealthy",
      uptime: Math.round(process.uptime() * 100) / 100,
      timestamp: new Date().toISOString(),
      dependencies: { api },
    },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
});
