import type { ProvenanceClass } from "@phantom/domain";

const PROVENANCE_RANK: Record<ProvenanceClass, number> = {
  SYNTHETIC: 0,
  PLANTED: 1,
  REAL: 2
};

export function provenanceRank(provenance: ProvenanceClass): number {
  return PROVENANCE_RANK[provenance];
}

/**
 * N4: Weakest-link provenance propagation (SYNTHETIC < PLANTED < REAL).
 * Returns SYNTHETIC if no provenance classes are provided.
 */
export function propagateProvenance(classes: readonly ProvenanceClass[]): ProvenanceClass {
  if (classes.length === 0) {
    return "SYNTHETIC";
  }
  let weakest: ProvenanceClass = "REAL";
  for (const item of classes) {
    if (PROVENANCE_RANK[item] < PROVENANCE_RANK[weakest]) {
      weakest = item;
    }
  }
  return weakest;
}
