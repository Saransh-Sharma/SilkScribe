import type { Document } from "./api";

// Store only the removed speaker and affected assignments. A later rename,
// split, line correction or independent speaker must survive Undo.
export function captureMerge(doc: Document, from: string, to: string) {
  const index = doc.speakers.findIndex((s) => s.id === from);
  return {
    index,
    removed: doc.speakers[index],
    to,
    segments: new Set(
      doc.segments.filter((s) => s.speaker === from).map((s) => s.id),
    ),
    turns: new Set(
      doc.turns.flatMap((turn, i) => (turn.speaker === from ? [i] : [])),
    ),
  };
}
export function revertMerge(
  doc: Document,
  merge: ReturnType<typeof captureMerge>,
): Document {
  if (!merge.removed || doc.speakers.some((s) => s.id === merge.removed.id))
    return doc;
  const speakers = doc.speakers.slice();
  speakers.splice(merge.index, 0, merge.removed);
  return {
    ...doc,
    speakers,
    segments: doc.segments.map((segment) =>
      merge.segments.has(segment.id) && segment.speaker === merge.to
        ? { ...segment, speaker: merge.removed.id }
        : segment,
    ),
    turns: doc.turns.map((turn, i) =>
      merge.turns.has(i) && turn.speaker === merge.to
        ? { ...turn, speaker: merge.removed.id }
        : turn,
    ),
  };
}
