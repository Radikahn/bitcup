import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { showError } from '../../controls';
import type { LinkTarget } from './targets';

/** App pages push, web pages open in the in-app browser, addresses go to the mail app. */
export function followLink(link: LinkTarget) {
  if (link.kind === 'app') {
    router.push(link.href);
    return;
  }
  const open = link.url.toLowerCase().startsWith('mailto:') ? Linking.openURL(link.url) : WebBrowser.openBrowserAsync(link.url);
  open.catch((error: unknown) => showError("Couldn't open the link", error));
}
