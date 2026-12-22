import { Camera, CameraRef, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { DEFAULT_COLLEGE } from '../config';
import { Icon, IconName, T } from '../ui/kit';
import { C } from '../ui/theme';
import type { MapProps, Pin } from './types';

/** The same OpenStreetMap tiles the web app uses. No Google Maps key is needed. */
const STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster' as const, source: 'osm' }],
};
const ICON: Record<Pin['kind'], IconName> = { bus: 'bus', stop: 'ellipse', mystop: 'location', college: 'school', picked: 'pin' };
const COLOR: Record<Pin['kind'], string> = { bus: C.navy, stop: C.brand, mystop: C.danger, college: C.ok, picked: C.warn };

export default function KambusMap({ pins, line, follow, fitKey, onPick, onPinPress, ref }: MapProps) {
  const camera = useRef<CameraRef>(null);
  const [loaded, setLoaded] = useState(false);
  const [userMoved, setUserMoved] = useState(false);

  const fit = useCallback(() => {
    if (!pins.length) return;
    const lngs = pins.map((p) => p.longitude);
    const lats = pins.map((p) => p.latitude);
    const [w, e, south, n] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    if (e - w < 0.002 && n - south < 0.002) camera.current?.easeTo({ center: [(w + e) / 2, (south + n) / 2], zoom: 15 });
    else camera.current?.fitBounds([w, south, e, n], { padding: { top: 60, right: 50, bottom: 60, left: 50 }, duration: 600, easing: 'ease' });
  }, [pins]);

  const fitted = useRef<string | null>(null);
  useEffect(() => {
    const key = fitKey ?? 'once';
    if (!loaded || follow || !pins.length || fitted.current === key) return;
    fitted.current = key;
    fit();
  }, [loaded, fitKey, pins.length, follow, fit]);

  useEffect(() => {
    if (!loaded || !follow || userMoved) return;
    camera.current?.easeTo({ center: [follow.longitude, follow.latitude], zoom: 16, bearing: follow.bearing ?? 0, duration: 900, easing: 'linear' });
  }, [loaded, follow, userMoved]);

  useImperativeHandle(ref, () => ({
    recenter: () => {
      setUserMoved(false);
      if (!follow) fit();
    },
  }));

  const route = useMemo(
    () =>
      line && line.length > 1
        ? { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line.map(([lat, lng]) => [lng, lat]) } }
        : null,
    [line],
  );

  return (
    <Map
      style={{ flex: 1 }}
      mapStyle={STYLE}
      logo={false}
      attribution
      touchPitch={false}
      onDidFinishLoadingMap={() => setLoaded(true)}
      onRegionWillChange={(e) => e.nativeEvent.userInteraction && setUserMoved(true)}
      onPress={(e) => {
        const [longitude, latitude] = e.nativeEvent.lngLat;
        onPick?.({ latitude, longitude });
      }}>
      <Camera ref={camera} initialViewState={{ center: [DEFAULT_COLLEGE.longitude, DEFAULT_COLLEGE.latitude], zoom: 12 }} />
      {route && (
        <GeoJSONSource id="route" data={route}>
          <Layer id="route-line" type="line" style={{ lineColor: C.brand, lineWidth: 5, lineOpacity: 0.85, lineCap: 'round', lineJoin: 'round' }} />
        </GeoJSONSource>
      )}
      {pins.map((p) => (
        <Marker key={p.id} id={p.id} lngLat={[p.longitude, p.latitude]}>
          <Pressable
            accessibilityRole={onPinPress ? 'button' : 'image'}
            accessibilityLabel={p.label ?? p.kind}
            onPress={onPinPress ? () => onPinPress(p.id) : undefined}
            style={{ alignItems: 'center', opacity: p.dim ? 0.45 : 1 }}>
            <View style={[s.pin, { backgroundColor: COLOR[p.kind] }, p.kind === 'stop' && s.small]}>
              <Icon name={ICON[p.kind]} size={p.kind === 'stop' ? 7 : 17} color="#fff" />
            </View>
            {p.kind !== 'stop' && !!p.label && <View style={s.label}><T semi size={11} numberOfLines={1}>{p.label}</T></View>}
          </Pressable>
        </Marker>
      ))}
    </Map>
  );
}
const s = StyleSheet.create({
  pin: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  small: { width: 18, height: 18, borderRadius: 9 },
  label: { backgroundColor: '#fff', borderRadius: 4, paddingHorizontal: 5, marginTop: 2, maxWidth: 130, borderWidth: 1, borderColor: C.line },
});
