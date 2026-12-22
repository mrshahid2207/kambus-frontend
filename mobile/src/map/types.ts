import type { Ref } from 'react';
import type { LatLng, Point } from '../lib/geo';

export type Pin = Point & {
  id: string;
  kind: 'bus' | 'stop' | 'mystop' | 'college' | 'picked';
  label?: string;
  /** Passed stop, or a bus whose phone went quiet. */
  dim?: boolean;
};
export interface MapHandle {
  /** Puts the camera back to fitting everything (or following). */
  recenter: () => void;
}
export interface MapProps {
  pins: Pin[];
  line?: LatLng[];
  /** Camera keeps this point centred until the user pans. */
  follow?: (Point & { bearing?: number | null }) | null;
  /** The map refits when this changes; otherwise the user keeps control of the view. */
  fitKey?: string;
  onPick?: (p: Point) => void;
  onPinPress?: (id: string) => void;
  ref?: Ref<MapHandle>;
}
