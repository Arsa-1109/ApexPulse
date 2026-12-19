/**
 * Code-split FIA circuit loader.
 * Metadata is bundled synchronously (~4 KB via circuit-meta.ts);
 * SVG paths and corner coordinate arrays load lazily per active circuit.
 */

import {
  CIRCUIT_META,
  CIRCUIT_NAMES,
  CIRCUIT_SLUGS,
  type CircuitCornerMarker,
  type CircuitGeometry,
  type CircuitMetaEntry,
  type CircuitMetadata,
  type CircuitSectorMarker,
} from "@/lib/circuit-meta";

export {
  CIRCUIT_META,
  CIRCUIT_NAMES,
  CIRCUIT_SLUGS,
  type CircuitCornerMarker,
  type CircuitGeometry,
  type CircuitMetaEntry,
  type CircuitMetadata,
  type CircuitSectorMarker,
};

const EMPTY_GEOMETRY: CircuitGeometry = {
  svgPath: "",
  startFinish: { x: 0, y: 0 },
  sectors: [],
  corners: [],
};

const geometryCache = new Map<string, Promise<CircuitGeometry>>();

export function getFallbackCircuit(name: string): CircuitMetadata {
  const meta =
    CIRCUIT_META[name] || CIRCUIT_META["Mexico City"] || CIRCUIT_META["Monza"];
  return { ...meta, ...EMPTY_GEOMETRY };
}

export function loadCircuitGeometry(name: string): Promise<CircuitGeometry> {
  const key = CIRCUIT_SLUGS[name] ? name : CIRCUIT_SLUGS["Mexico City"] ? "Mexico City" : "Monza";
  const slug = CIRCUIT_SLUGS[key];
  const existing = geometryCache.get(slug);
  if (existing) return existing;

  const promise = import(`@/data/circuits/${slug}.json`)
    .then((mod) => (mod.default ?? mod) as CircuitGeometry)
    .catch(() => EMPTY_GEOMETRY);
  geometryCache.set(slug, promise);
  return promise;
}

export async function loadCircuitMetadata(name: string): Promise<CircuitMetadata> {
  const meta =
    CIRCUIT_META[name] || CIRCUIT_META["Mexico City"] || CIRCUIT_META["Monza"];
  const geom = await loadCircuitGeometry(meta.name);
  return { ...meta, ...geom };
}
