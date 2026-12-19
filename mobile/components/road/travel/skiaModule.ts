// The ONLY place that loads @shopify/react-native-skia. Skia is a native module: a dev client / binary built before it
// was added does not have it, and importing it there throws. Load it behind try/catch and probe it once; null means
// "not available" and callers must render the static RoadScene instead.
import { TurboModuleRegistry } from 'react-native';
import type * as SkiaTypes from '@shopify/react-native-skia';

export type SkiaModule = typeof SkiaTypes;

let cached: SkiaModule | null | undefined;

export function getSkia(): SkiaModule | null {
  if (cached !== undefined) return cached;
  // Check the native module before requiring: a require that fails at module init is reported by Metro
  // as a fatal error before our catch runs (a red screen in dev, a crash in release).
  if (TurboModuleRegistry.get('RNSkiaModule') == null) {
    if (__DEV__) console.log('[road] Skia is not in this build; using the static road');
    cached = null;
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@shopify/react-native-skia') as SkiaModule;
    // Touch the JSI API and the view components once; any of these throws on a binary without the native module.
    const path = mod.Skia.Path.Make();
    const rec = mod.Skia.PictureRecorder();
    rec.beginRecording(mod.Skia.XYWHRect(0, 0, 1, 1));
    rec.finishRecordingAsPicture();
    if (!path || !mod.Canvas || !mod.Picture || !mod.SkiaPictureView) throw new Error('Skia incomplete');
    cached = mod;
  } catch {
    cached = null;
  }
  return cached;
}
