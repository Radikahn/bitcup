import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { SessionProvider, useSessionState } from '@/auth/session-provider';
import { applyStoredAppearance } from '@/features/accounts/appearance';
import { palettes } from '@/ui';

void SplashScreen.preventAutoHideAsync();
applyStoredAppearance();

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  const colors = palettes[dark ? 'dark' : 'light'];
  const base = dark ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{
        ...base,
        colors: { ...base.colors, primary: colors.accent, background: colors.background, card: colors.surface, text: colors.text, border: colors.border },
      }}>
      <KeyboardProvider>
        <SessionProvider>
          <RootStack />
        </SessionProvider>
      </KeyboardProvider>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}

function RootStack() {
  const { ready, activeId } = useSessionState();
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  if (!ready) return null;
  // Both sides are guarded: a screen only redirects when its own guard fails, so signing in or
  // out moves the user without any navigation calls.
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Protected guard={activeId !== null} redirectTo="sign-in">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={activeId === null} redirectTo="(app)">
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-in-token" />
      </Stack.Protected>
    </Stack>
  );
}
