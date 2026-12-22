import * as WebBrowser from 'expo-web-browser';

import { appInfo } from '@/lib/app-info';
import { Row, showError } from '@/ui';

/** Rows for a Section, which draws a separator per child, so this is a list rather than a component. */
export const legalRows = () =>
  [
    { title: 'Privacy policy', icon: 'lock' as const, url: appInfo.privacyPolicyUrl },
    { title: 'Support', icon: 'external' as const, url: appInfo.supportUrl },
  ]
    .filter(({ url }) => url)
    .map(({ title, icon, url }) => (
      <Row
        key={title}
        leading={icon}
        title={title}
        onPress={() => void WebBrowser.openBrowserAsync(url).catch((error: unknown) => showError("Couldn't open the page", error))}
      />
    ));
