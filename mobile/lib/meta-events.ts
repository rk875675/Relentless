import { Platform } from 'react-native';

const DISABLED =
  process.env.EXPO_PUBLIC_FACEBOOK_DISABLE === '1' ||
  process.env.EXPO_PUBLIC_FACEBOOK_DISABLE === 'true';

const APP_ID = (process.env.EXPO_PUBLIC_FACEBOOK_APP_ID ?? '1788711075664524').trim();
const CLIENT_TOKEN = (process.env.EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN ?? '').trim();

type EventParams = Record<string, string | number>;

type FbModule = {
  Settings: { initializeSDK: () => void };
  AppEventsLogger: {
    logEvent: (eventName: string, ...args: Array<number | EventParams>) => void;
    flush: () => void;
  };
  AppEvents?: { CompletedRegistration?: string };
};

let sdk: FbModule | null | undefined;
let started = false;

function loadSdk(): FbModule | null {
  if (sdk !== undefined) return sdk;
  try {
    sdk = require('react-native-fbsdk-next') as FbModule;
    return sdk;
  } catch {
    sdk = null;
    return null;
  }
}

function metaEnabled(): boolean {
  return (
    !DISABLED &&
    (Platform.OS === 'ios' || Platform.OS === 'android') &&
    APP_ID.length > 0 &&
    CLIENT_TOKEN.length > 0 &&
    loadSdk() != null
  );
}

/** Starts the Facebook SDK once. No-ops when the kill switch is on or the native module is absent. */
export function initMetaOnce(): void {
  if (started) return;
  if (!metaEnabled()) {
    if (__DEV__ && CLIENT_TOKEN.length === 0) {
      console.log('[Meta] disabled: missing client token');
    }
    return;
  }
  try {
    loadSdk()?.Settings.initializeSDK();
    started = true;
  } catch {
    sdk = null;
  }
}

/** Standard CompletedRegistration event. Call from the existing once-per-user signup path. */
export function logMetaCompletedRegistration(): void {
  const fb = metaEnabled() ? loadSdk() : null;
  if (!fb) return;
  try {
    const name = fb.AppEvents?.CompletedRegistration ?? 'fb_mobile_complete_registration';
    fb.AppEventsLogger.logEvent(name);
    if (__DEV__) fb.AppEventsLogger.flush();
  } catch {
    // Signup must finish even if Meta is unavailable.
  }
}
