/**
 * Server-only RSC fetch helpers with ISR revalidation and build-safe timeouts.
 * Returns null cleanly if the FastAPI backend is offline during `next build`.
 */

const SERVER_API_BASE =
  process.env.API_INTERNAL_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://127.0.0.1:8000";

export async function fetchServerJson<T>(
  path: string,
  revalidateSeconds = 300,
  timeoutMs = 2500
): Promise<{ data: T | null; ms: number }> {
  const start = Date.now();
  try {
    const res = await fetch(`${SERVER_API_BASE}${path}`, {
      next: { revalidate: revalidateSeconds },
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    const ms = Math.max(1, Date.now() - start);
    if (!res.ok) return { data: null, ms };
    const data = (await res.json()) as T;
    return { data, ms };
  } catch {
    return { data: null, ms: 0 };
  }
}
