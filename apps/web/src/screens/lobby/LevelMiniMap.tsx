import { getLevel, hasLevel, type LevelDef } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { useMemo, type ReactNode } from "react";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { usePicture } from "../../ui/pictures";
import { LEVEL_MAP_THEMES, MAP_COLORS, SLOT_COLORS, SLOT_COLOR_NAMES } from "../../ui/theme";

const DEFAULT_CELL = 16;
/** Of the walls round every kitchen, this much of a cell is left out of the picture. */
const CROP = 0.6;

/** What stands on a crate or a station, in a cell one unit wide: enough to tell them apart. */
const DETAILS: Readonly<Record<string, ReactNode>> = {
  board: (
    <rect
      x="0.16"
      y="0.16"
      width="0.68"
      height="0.42"
      rx="0.06"
      style={{ fill: "var(--kc-egg-50)" }}
      opacity="0.45"
    />
  ),
  stove: (
    <g fill="none" style={{ stroke: "var(--kc-then-950)" }} strokeWidth="0.09" opacity="0.75">
      <circle cx="0.5" cy="0.38" r="0.25" />
      <circle cx="0.5" cy="0.38" r="0.08" />
    </g>
  ),
  grill: (
    <path
      d="M0.14 0.18h0.72M0.14 0.32h0.72M0.14 0.46h0.72M0.14 0.6h0.72"
      style={{ stroke: "var(--kc-son-400)" }}
      strokeWidth="0.06"
      opacity="0.8"
    />
  ),
  sink: (
    <rect
      x="0.18"
      y="0.16"
      width="0.64"
      height="0.44"
      rx="0.1"
      style={{ fill: "var(--kc-then-950)" }}
      opacity="0.4"
    />
  ),
  // The tray of the sink, with clean plates that stand in it: the two are one washing place.
  "dish-rack": (
    <g data-detail="dish-rack">
      <rect
        x="0.12"
        y="0.16"
        width="0.76"
        height="0.44"
        rx="0.1"
        style={{ fill: "var(--kc-then-950)" }}
        opacity="0.4"
      />
      <path
        d="M0.3 0.15v0.38M0.5 0.15v0.38M0.7 0.15v0.38"
        style={{ stroke: "var(--kc-egg-50)" }}
        strokeWidth="0.11"
        strokeLinecap="round"
      />
    </g>
  ),
  trash: <circle cx="0.5" cy="0.4" r="0.26" style={{ fill: "var(--kc-then-950)" }} opacity="0.5" />,
  "plate-stack": <Dishes colour="var(--kc-egg-50)" />,
  "bowl-stack": <Dishes colour="var(--kc-slot-sky)" />,
  "dirty-return": <Dishes colour="var(--kc-then-500)" />,
  "serving-window": (
    <path
      d="M0 0h0.25v0.5h-0.25zM0.5 0h0.25v0.5h-0.25z"
      style={{ fill: "var(--kc-egg-50)" }}
      opacity="0.85"
    />
  ),
};

function Dishes({ colour }: { colour: string }) {
  return (
    <g style={{ stroke: "var(--kc-then-950)" }} strokeOpacity="0.45" strokeWidth="0.04">
      <circle cx="0.5" cy="0.4" r="0.3" style={{ fill: colour }} />
      <circle cx="0.5" cy="0.4" r="0.17" fill="none" />
    </g>
  );
}

/** The food in a crate: its own part of the sheet, cut out by a nested view. */
function CrateFood({ ingredient }: { ingredient: string }) {
  const picture = usePicture(`ingredient:${ingredient}:raw`);
  if (picture === null) return null;
  const { url, column, row, columns, rows } = picture;
  return (
    <svg x="0.03" y="-0.07" width="0.94" height="0.94" viewBox={`${column} ${row} 1 1`}>
      <image href={url} width={columns} height={rows} />
    </svg>
  );
}

/** The level's grid as coloured cells (extra stations for `playerCount` included) with the food of
 * each crate, spawns as dots. It fills the box it is in, and its ground runs on to the edges. */
export function LevelMiniMap({
  levelId,
  playerCount,
  cell = DEFAULT_CELL,
  level,
}: {
  levelId: string;
  playerCount: PlayerCount;
  cell?: number;
  /** The level itself, for one that is not in the list of levels. */
  level?: LevelDef;
}) {
  const t = useT();
  const runtime = useMemo(() => {
    const def = level ?? (hasLevel(levelId) ? getLevel(levelId) : null);
    return def === null ? null : loadLevel(def, playerCount);
  }, [level, levelId, playerCount]);
  if (runtime === null) return null;
  const { def, width, height, tiles, stationIdAt, stations, spawns } = runtime;
  const nameKey = `level.${levelId}`;
  const name = t.has(nameKey) ? t(nameKey) : levelId;

  const palette = LEVEL_MAP_THEMES[def.theme];
  const fillOf = (kind: string) => palette?.[kind] ?? MAP_COLORS[kind] ?? MAP_COLORS.floor;
  const cells = [];
  const details = [];
  let shade = `M${-width * cell} ${-height * cell}h${3 * width * cell}v${3 * height * cell}h${-3 * width * cell}zM0 0v${height * cell}h${width * cell}v${-height * cell}z`;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      const stationId = stationIdAt[at] ?? 0;
      const station = stationId > 0 ? stations[stationId - 1] : undefined;
      const kind = station ? station.type : (tiles[at] ?? "floor");
      cells.push(
        <rect
          key={at}
          x={x * cell}
          y={y * cell}
          width={cell}
          height={cell}
          fill={fillOf(kind)}
          data-cell={kind}
        />,
      );
      if (station) {
        const food = station.crateIngredient;
        details.push(
          <g key={at} transform={`translate(${x * cell} ${y * cell}) scale(${cell})`}>
            {/* The front of the block, seen from above and a little before it. */}
            <rect
              y="0.74"
              width="1"
              height="0.26"
              style={{ fill: "var(--kc-then-950)" }}
              opacity="0.38"
            />
            <path
              d="M0 0.02h1M0.01 0v1"
              style={{ stroke: "var(--kc-egg-50)" }}
              strokeWidth="0.03"
              opacity="0.16"
            />
            {food ? <CrateFood ingredient={food} /> : (DETAILS[kind] ?? null)}
          </g>,
        );
      } else if (kind === "wall") {
        shade += `M${x * cell} ${y * cell}h${cell}v${cell}h${-cell}z`;
      } else if (kind === "floor" && (x + y) % 2 === 0) {
        details.push(
          <rect
            key={at}
            x={x * cell}
            y={y * cell}
            width={cell}
            height={cell}
            style={{ fill: "var(--kc-then-700)" }}
          />,
        );
      }
    }
  }

  return (
    <svg
      width={width * cell}
      height={height * cell}
      viewBox={`${CROP * cell} ${CROP * cell} ${(width - 2 * CROP) * cell} ${(height - 2 * CROP) * cell}`}
      role="img"
      aria-label={t.plural("lobby.miniMapLabel", playerCount, { level: name })}
      data-testid={`lobby-minimap-${levelId}`}
      shapeRendering="crispEdges"
    >
      <rect
        x={-width * cell}
        y={-height * cell}
        width={3 * width * cell}
        height={3 * height * cell}
        fill={fillOf(tiles[0] ?? "wall")}
      />
      {cells}
      {/* The walls and the ground round them stand back from the kitchen. */}
      <path d={shade} style={{ fill: "var(--kc-then-950)" }} opacity="0.5" />
      <g shapeRendering="auto">{details}</g>
      {spawns.slice(0, playerCount).map((s, i) => (
        <circle
          key={i}
          shapeRendering="auto"
          cx={(s.x + 0.5) * cell}
          cy={(s.y + 0.5) * cell}
          r={cell * 0.32}
          fill={SLOT_COLORS[SLOT_COLOR_NAMES[i] ?? "coral"]}
          style={{ stroke: "var(--kc-egg-50)" }}
          strokeWidth={Math.max(1, cell / 8)}
          data-spawn={i}
        />
      ))}
    </svg>
  );
}
