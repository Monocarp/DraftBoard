import { normalizePosition } from "@/lib/types";

/** A player's position as plain small capitals (no coloured pill). */
export default function PositionBadge({ position }: { position: string | null }) {
  const normalized = normalizePosition(position);
  return (
    <span className="label-caps text-[13px] text-ink">
      {normalized || "—"}
    </span>
  );
}
