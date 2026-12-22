import { useImperativeHandle } from 'react';
import { View } from 'react-native';
import { T } from '../ui/kit';
import { C } from '../ui/theme';
import type { MapProps } from './types';

/** MapLibre's React Native library has no web version. Web is only a preview of the other UI. */
export default function KambusMap({ pins, line, ref }: MapProps) {
  useImperativeHandle(ref, () => ({ recenter: () => {} }));
  return (
    <View style={{ flex: 1, minHeight: 160, backgroundColor: C.infoBg, alignItems: 'center', justifyContent: 'center' }}>
      <T semi color={C.muted}>Map (shown on phones)</T>
      <T size={12} color={C.muted}>{`${pins.length} pins, ${line?.length ?? 0} route points`}</T>
    </View>
  );
}
