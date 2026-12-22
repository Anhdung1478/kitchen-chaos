import { getLevel, hasLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { useMemo } from "react";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { LEVEL_MAP_THEMES, MAP_COLORS, SLOT_COLORS, SLOT_COLOR_NAMES } from "../../ui/theme";

const DEFAULT_CELL = 8;

/** The level's grid as coloured cells (extra stations for `playerCount` included), spawns as dots. */
export function LevelMiniMap({
  levelId,
  playerCount,
  cell = DEFAULT_CELL,
}: {
  levelId: string;
  playerCount: PlayerCount;
  cell?: number;
}) {
  const t = useT();
  const runtime = useMemo(
    () => (hasLevel(levelId) ? loadLevel(getLevel(levelId), playerCount) : null),
    [levelId, playerCount],
  );
  if (runtime === null) return null;
  const { def, width, height, tiles, stationIdAt, stations, spawns } = runtime;
  const nameKey = `level.${levelId}`;
  const name = t.has(nameKey) ? t(nameKey) : levelId;

  const levelPalette = LEVEL_MAP_THEMES[def.theme];
  const cells = [];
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
          fill={levelPalette?.[kind] ?? MAP_COLORS[kind] ?? MAP_COLORS.floor}
          data-cell={kind}
        />,
      );
    }
  }

  return (
    <svg
      width={width * cell}
      height={height * cell}
      viewBox={`0 0 ${width * cell} ${height * cell}`}
      role="img"
      aria-label={t.plural("lobby.miniMapLabel", playerCount, { level: name })}
      data-testid={`lobby-minimap-${levelId}`}
      shapeRendering="crispEdges"
      style={{ maxWidth: "100%", height: "auto" }}
    >
      {cells}
      {spawns.slice(0, playerCount).map((s, i) => (
        <circle
          key={i}
          cx={(s.x + 0.5) * cell}
          cy={(s.y + 0.5) * cell}
          r={cell * 0.32}
          fill={SLOT_COLORS[SLOT_COLOR_NAMES[i] ?? "coral"]}
          style={{ stroke: "var(--kc-ink-800)" }}
          strokeWidth={Math.max(1, cell / 8)}
          data-spawn={i}
        />
      ))}
    </svg>
  );
}
