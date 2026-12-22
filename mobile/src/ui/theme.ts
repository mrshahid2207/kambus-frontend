/** Colours come from kambus.css, so both generations of the app look related. */
export const C = {
  navy: '#173541', muted: '#52707a', brand: '#4a6f79', tint: '#85adbb', bg: '#fafaf8', surface: '#ffffff', line: '#e3e8e8',
  danger: '#b02a34', dangerBg: '#fbe6e7', warn: '#8a5f0a', warnBg: '#fbf1dc', ok: '#256b4c', okBg: '#e4f2eb', infoBg: '#e8eff1',
};
export type Tone = 'ok' | 'warn' | 'danger' | 'info';
export const TONE: Record<Tone, { fg: string; bg: string }> = {
  ok: { fg: C.ok, bg: C.okBg },
  warn: { fg: C.warn, bg: C.warnBg },
  danger: { fg: C.danger, bg: C.dangerBg },
  info: { fg: C.navy, bg: C.infoBg },
};
export const F = { regular: 'IBMPlexSans_400Regular', semi: 'IBMPlexSans_600SemiBold' };
export const RADIUS = 12;
