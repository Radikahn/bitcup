import { Redirect } from 'expo-router';
import type { ComponentType } from 'react';

/** Also on in optimised bundles made for measuring: EXPO_PUBLIC_GALLERY=1 bunx expo start --no-dev --minify */
const enabled = __DEV__ || process.env.EXPO_PUBLIC_GALLERY === '1';
// A static import would put the gallery in release bundles too.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Gallery: ComponentType = enabled ? require('@/ui/rich/dev/gallery').default : () => <Redirect href="/" />;

export default function Rendering() {
  return <Gallery />;
}
