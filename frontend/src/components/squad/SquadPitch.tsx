import { useMutation } from "@tanstack/react-query";
import type { CSSProperties, ReactNode } from "react";

import { errorText } from "../../api/errors";
import type { LiveState } from "../../api/realtime";
import {
  setMyTeamFormation,
  type Team,
  type TeamPlayer,
} from "../../api/setup";
import { points } from "../../hooks/useLiveAuction";
import {
  pitchPlan,
  positionOf,
  POSITIONS,
  type Position,
} from "../../pages/bidder/desk/plan";

const CARD = "rounded-2xl bg-white p-4 shadow-sm";
const H = "font-display text-lg font-extrabold text-emerald-950";

// Rows of the pitch from the attack down; spots spread evenly across each row.
const ROWS: { pos: Position; top: number }[] = [
  { pos: "FWD", top: 14 },
  { pos: "MID", top: 40 },
  { pos: "DEF", top: 66 },
  { pos: "GK", top: 89 },
];

/** Last word of a name, so labels fit on the pitch. */
function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
}

/**
 * Squad on a pitch (idea 3): the side is the admin's minimum squad (7 means 7 a side) in the
 * team's own formation; the rest of the maximum squad sits on the bench as substitutes.
 */
export function SquadPitch({
  live,
  team,
  editable = false,
  tabs,
}: {
  live: LiveState;
  team: Team;
  editable?: boolean;
  tabs?: ReactNode;
}) {
  const plan = pitchPlan(team);
  const { formation, shape } = plan;
  const options = team.formation_options?.length
    ? team.formation_options
    : [formation];
  const side = team.side_size ?? POSITIONS.reduce((n, p) => n + shape[p], 0);
  const ghostPos = live.player ? positionOf(live.player.category) : null;
  const ghostOnPitch =
    ghostPos !== null && plan.onPitch[ghostPos].length < shape[ghostPos];
  const change = useMutation({
    mutationFn: (f: string) => setMyTeamFormation(team.id, f),
  });

  const spot = (
    key: string,
    label: string,
    p: TeamPlayer | undefined,
    ghost: boolean,
    style: CSSProperties,
    extra = "",
  ) => (
    <div
      key={key}
      className={`px-0.5 text-center text-[0.7rem] font-bold leading-tight text-white drop-shadow ${extra}`}
      style={style}
    >
      <span
        className={`mx-auto mb-1 grid h-9 w-9 place-items-center rounded-full border-2 text-[0.65rem] ${
          p
            ? "border-white bg-blue-800"
            : ghost
              ? "border-amber-100 bg-amber-400 text-amber-950"
              : "border-dashed border-white/80"
        }`}
      >
        {label}
      </span>
      <span
        className="block truncate"
        title={p?.name ?? (ghost ? live.player?.name : undefined)}
      >
        {p
          ? surname(p.name)
          : ghost
            ? `${surname(live.player?.name ?? "")}?`
            : "empty"}
      </span>
      {p && (
        <span className="block text-[0.65rem] font-semibold text-white/85">
          {p.is_captain ? "Captain" : points(p.points)}
        </span>
      )}
    </div>
  );

  return (
    <section
      aria-label={editable ? "Squad on the pitch" : `${team.name} squad`}
      className={CARD}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`${H}`}>
          {editable ? "My squad" : team.name} · {team.players.length}/
          {live.max_players}
        </h2>
        {!editable ? (
          <p className="shrink-0 rounded-lg bg-emerald-100 px-2 py-1 text-sm font-semibold text-emerald-950">
            Formation {formation}
          </p>
        ) : (
          <label className="flex shrink-0 items-center gap-2 text-sm font-medium text-emerald-900">
            Formation
            <select
              className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-sm font-semibold text-emerald-950"
              value={formation}
              disabled={
                change.isPending ||
                live.status === "completed" ||
                options.length < 2
              }
              onChange={(e) => change.mutate(e.target.value)}
            >
              {options.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {tabs}
      <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
        {side} a side
        {team.substitutes
          ? ` + ${team.substitutes} substitute${team.substitutes === 1 ? "" : "s"}`
          : ""}{" "}
        · set by the admin's squad size
      </p>
      <div
        className="relative mt-2 h-80 overflow-hidden rounded-xl border-2 border-white/80 bg-[repeating-linear-gradient(0deg,#15803d_0_32px,#16a34a_32px_64px)]"
        role="img"
        aria-label={`Formation ${formation}, ${side} a side`}
      >
        <div
          aria-hidden
          className="absolute inset-x-0 top-1/2 border-t-2 border-white/60"
        />
        <div
          aria-hidden
          className="absolute left-1/2 top-0 h-12 w-32 -translate-x-1/2 border-2 border-t-0 border-white/60"
        />
        <div
          aria-hidden
          className="absolute bottom-0 left-1/2 h-12 w-32 -translate-x-1/2 border-2 border-b-0 border-white/60"
        />
        {ROWS.filter(({ pos }) => shape[pos] > 0).map(({ pos, top }) => {
          const slots = shape[pos];
          const have = plan.onPitch[pos];
          return Array.from({ length: slots }, (_, i) =>
            spot(
              `${pos}-${i}`,
              pos,
              have[i],
              !have[i] && ghostOnPitch && ghostPos === pos && i === have.length,
              {
                position: "absolute",
                left: `${((i + 1) * 100) / (slots + 1)}%`,
                top: `${top}%`,
                width: `${100 / (slots + 1)}%`,
                transform: "translate(-50%, -50%)",
              },
            ),
          );
        })}
      </div>
      {plan.benchSlots > 0 && (
        <div
          role="group"
          aria-label="Substitutes"
          className="mt-2 rounded-xl bg-emerald-900 px-2 pb-2 pt-1.5"
        >
          <p className="mb-1 px-1 text-[0.7rem] font-bold uppercase tracking-wide text-emerald-100">
            Bench · {plan.bench.length}/{plan.benchSlots} substitutes
          </p>
          <div
            className="grid gap-1"
            style={{
              gridTemplateColumns: `repeat(${Math.min(plan.benchSlots, 5)}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: plan.benchSlots }, (_, i) => {
              const p = plan.bench[i];
              const ghost =
                !p &&
                !ghostOnPitch &&
                ghostPos !== null &&
                i === plan.bench.length;
              return spot(
                `sub-${i}`,
                p
                  ? (positionOf(p.category) ?? "SUB")
                  : ghost && ghostPos
                    ? ghostPos
                    : "SUB",
                p,
                ghost,
                {},
              );
            })}
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-emerald-800">
        {POSITIONS.map(
          (p) => `${p} ${plan.onPitch[p].length}/${shape[p]}`,
        ).join(" · ")}{" "}
        · yellow = player on stage
      </p>
      {change.isError && (
        <p role="alert" className="mt-1 text-sm font-medium text-red-800">
          {errorText(change.error)}
        </p>
      )}
    </section>
  );
}
