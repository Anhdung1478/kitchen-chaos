/** Internal to snapshot/: the wire form last committed, so deltas can be computed. */
export interface SnapshotCache {
  items: Map<number, string>; // id → serialised ItemSnap
  stations: Map<number, string>; // id → serialised StationSnap
  orderIds: string; // serialised list of open order ids
  env: string; // serialised EnvSnap[]
  removedItems: number[]; // destroyed since the last commit
}
