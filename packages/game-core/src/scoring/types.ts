export interface ScoreState {
  score: number; // never below 0
  combo: number; // 1–4: the multiplier the next in-order serve will use
  bestCombo: number; // highest multiplier applied to a served order (1 if none)
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number; // Σ tip × combo over served orders
}
