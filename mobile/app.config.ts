import type { ExpoConfig } from 'expo/config';
import { withAppBuildGradle } from 'expo/config-plugins';

// One codebase, two installable apps. APP_VARIANT picks which one is built.
// EXPO_PUBLIC_APP_VARIANT is what the JavaScript reads, so both are kept in step.
type Variant = 'rider' | 'ops';
const variant: Variant = process.env.EXPO_PUBLIC_APP_VARIANT === 'ops' ? 'ops' : 'rider';
const ops = variant === 'ops';

const plugins: ExpoConfig['plugins'] = [
  'expo-secure-store',
  'expo-font',
  '@maplibre/maplibre-react-native',
  '@react-native-community/datetimepicker',
  ['expo-splash-screen', { image: `./assets/${variant}/logo.png`, imageWidth: 180, backgroundColor: '#ffffff' }],
  ['expo-notifications', { color: '#173541', defaultChannel: 'kambus_alerts' }],
  [
    'expo-location',
    ops
      ? {
          locationWhenInUsePermission: 'KAMBUS shares your bus location with students during a trip.',
          locationAlwaysAndWhenInUsePermission:
            'KAMBUS keeps sharing the bus location during a trip when the screen is off.',
          isIosBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        }
      : { locationWhenInUsePermission: 'KAMBUS uses your location to find a replacement bus near you.' },
  ],
];

if (ops) {
  plugins.push(['expo-camera', { cameraPermission: 'KAMBUS scans student passes.', recordAudioAndroid: false }]);
  plugins.push([
    'expo-speech-recognition',
    {
      microphonePermission: 'KAMBUS listens when you tap the mic in the assistant.',
      speechRecognitionPermission: 'KAMBUS turns your spoken question into text.',
    },
  ]);
}

const config: ExpoConfig = {
  name: ops ? 'KAMBUS Ops' : 'KAMBUS Rider',
  slug: ops ? 'kambus-ops' : 'kambus-rider',
  scheme: ops ? 'kambusops' : 'kambus',
  version: process.env.KAMBUS_VERSION ?? '2.0.0',
  orientation: 'portrait',
  icon: `./assets/${variant}/icon.png`,
  userInterfaceStyle: 'light',
  ios: { bundleIdentifier: ops ? 'com.kambus.ops' : 'com.kambus.rider', supportsTablet: true },
  android: {
    // Same IDs as the current Android apps, so this ships as an update to them.
    package: ops ? 'com.kambus.ops' : 'com.kambus.rider',
    // Phones and the Play Store only accept an update with a higher number. The release workflow counts up.
    versionCode: Number(process.env.KAMBUS_VERSION_CODE ?? 100),
    allowBackup: false,
    permissions: ['android.permission.POST_NOTIFICATIONS'],
    // Libraries add these on their own. Rider never opens the camera or the microphone.
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      ...(ops ? [] : ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO']),
    ],
    adaptiveIcon: { foregroundImage: `./assets/${variant}/adaptive-foreground.png`, backgroundColor: '#17333f' },
    googleServicesFile: `../kambus-${variant}/app/google-services.json`,
  },
  plugins,
};

// Release builds are signed with our own key when one is given, see RELEASE.md. Without it they
// get the public debug key, which is only good for testing. The password is read by Gradle
// from the environment, so it is never written to a file.
const signed = (c: ExpoConfig): ExpoConfig =>
  withAppBuildGradle(c, (mod) => {
    const debugKey = /(release \{[^}]*?signingConfig signingConfigs\.)debug/;
    const gradle = mod.modResults.contents;
    if (!debugKey.test(gradle) || !gradle.includes('signingConfigs {')) {
      throw new Error('The Android template has changed: the release key could not be set.');
    }
    mod.modResults.contents = gradle.replace(debugKey, '$1release').replace(
      'signingConfigs {',
      `signingConfigs {
        release {
            storeFile file(System.getenv('KAMBUS_KEYSTORE'))
            storePassword System.getenv('KAMBUS_KEYSTORE_PASSWORD')
            keyAlias 'kambus'
            keyPassword System.getenv('KAMBUS_KEYSTORE_PASSWORD')
        }`,
    );
    return mod;
  });

export default process.env.KAMBUS_KEYSTORE ? signed(config) : config;
