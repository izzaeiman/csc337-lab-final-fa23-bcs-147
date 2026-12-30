/** In the (list) group so that it does not wrap /resources/[id], which must be able to send a 404. */
export default function Loading() {
  return (
    <div role="status">
      <h1 className="text-4xl">Clinic slots</h1>
      <p className="mt-2 text-muted">Loading slots…</p>
      <div aria-hidden className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="h-40 animate-pulse bg-white" />
        ))}
      </div>
    </div>
  );
}
