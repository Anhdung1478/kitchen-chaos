export interface ChefBody {
  x: number; // centre, tiles (float)
  y: number;
  vx: number; // tiles/s
  vy: number;
  facing: number; // integer 0–255, §5.3. Stored quantised so a snapshot restores it exactly
  dashTicks: number; // dash ticks left (0 = not dashing)
  dashCooldownTicks: number; // ticks until a new dash may start
}

export interface MoveInput {
  mx: number; // already clamped: finite, length ≤ 1
  my: number;
  dash: boolean;
}

export interface CollisionWorld {
  readonly width: number;
  readonly height: number;
  /** 1 = blocks chefs, 0 = walkable. Row-major y * width + x. Everything outside the grid blocks. */
  readonly solid: Uint8Array;
}
