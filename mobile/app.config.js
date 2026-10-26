// Reads the Facebook app id and client token from the environment at build
// time. The client token is never written into this file.
const APP_ID_FALLBACK = '1788711075664524';

module.exports = ({ config }) => {
  const appId = (process.env.EXPO_PUBLIC_FACEBOOK_APP_ID || APP_ID_FALLBACK).trim();
  const clientToken = (process.env.EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN || '').trim();
  const disabled =
    process.env.EXPO_PUBLIC_FACEBOOK_DISABLE === '1' ||
    process.env.EXPO_PUBLIC_FACEBOOK_DISABLE === 'true';
  const plugins = (config.plugins || []).filter((plugin) => {
    if (plugin === 'react-native-fbsdk-next') return false;
    return !(Array.isArray(plugin) && plugin[0] === 'react-native-fbsdk-next');
  });
  plugins.push([
    'react-native-fbsdk-next',
    {
      appID: appId,
      clientToken,
      displayName: 'Relentless',
      scheme: `fb${appId}`,
      isAutoInitEnabled: false,
      autoLogAppEventsEnabled: !disabled && clientToken.length > 0,
      advertiserIDCollectionEnabled: false,
      iosUserTrackingPermission: false,
    },
  ]);
  return { ...config, plugins };
};
