import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { NavigationContainer } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ComponentType, useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LoginScreen } from './auth/LoginScreen';
import { LanguageProvider } from './i18n';
import { usePushRegistration } from './push/push';
import { SessionProvider, useSession } from './session/session';
import { FeedbackHost } from './ui/feedback';
import { navTheme } from './ui/navigation';

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Root({ Home }: { Home: ComponentType }) {
  const { ready, session } = useSession();
  const [fonts, fontError] = useFonts({ IBMPlexSans_400Regular, IBMPlexSans_600SemiBold });
  const start = ready && (fonts || !!fontError);
  usePushRegistration(session);
  useEffect(() => {
    if (start) void SplashScreen.hideAsync().catch(() => {});
  }, [start]);
  if (!start) return null;
  // The key drops every screen of the previous account when someone else signs in.
  return session ? <NavigationContainer key={session.token} theme={navTheme}><Home /></NavigationContainer> : <LoginScreen />;
}

export default function App({ Home }: { Home: ComponentType }) {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <LanguageProvider>
        <SessionProvider>
          <Root Home={Home} />
          <FeedbackHost />
        </SessionProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
