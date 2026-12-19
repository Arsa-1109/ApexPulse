/**
 * Client-side opaque workspace UUIDv4 token for isolated CRUD persistence.
 */

const WORKSPACE_STORAGE_KEY = "apexpulse_workspace_id";
const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let memoryFallbackId: string | null = null;

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getWorkspaceId(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    const existing = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (existing && UUID_V4_RE.test(existing)) {
      return existing;
    }
    const created = generateUuidV4();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, created);
    return created;
  } catch {
    if (!memoryFallbackId) {
      memoryFallbackId = generateUuidV4();
    }
    return memoryFallbackId;
  }
}
