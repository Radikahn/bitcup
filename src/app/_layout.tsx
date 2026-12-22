import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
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
    </ThemeProvider>
  );
}

function RootStack() {
  const { ready, activeId } = useSessionState();
  const dark = useColorScheme() === 'dark';
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  if (!ready) return null;
  // Both sides are guarded: a screen only redirects when its own guard fails, so signing in or
  // out moves the user without any navigation calls.
  return (
    // The clock has to follow the app's own appearance setting. Left alone, native screens use the
    // phone's, which hides it when the two differ.
    <Stack screenOptions={{ headerShown: false, animation: 'fade', statusBarStyle: dark ? 'light' : 'dark' }}>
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
