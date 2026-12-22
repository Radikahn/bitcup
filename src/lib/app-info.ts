import Constants from 'expo-constants';

/** Facts about the app shown on the sign-in and About screens. A link left empty is not shown. */
export const appInfo = {
  name: 'BitCup',
  version: Constants.expoConfig?.version ?? '',
  tagline: 'Review pull requests, browse code and watch pipelines on Bitbucket Cloud.',
  independence: 'BitCup is an independent app, not made or endorsed by Atlassian. Bitbucket is a trademark of Atlassian.',
  // Both are required for App Store submission.
  privacyPolicyUrl: '',
  supportUrl: '',
};
