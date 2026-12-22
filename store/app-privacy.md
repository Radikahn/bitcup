# App Privacy answers

In App Store Connect > App Privacy: **"No, we do not collect data from this app"** (label: *Data Not Collected*).
Tracking: **No**.

Apple's definition ([App privacy details](https://developer.apple.com/app-store/app-privacy-details/)):

> "Collect" refers to transmitting data off the device in a way that allows you and/or your third-party partners to
> access it for a period longer than what is necessary to service the transmitted request in real time.

- Sign-in details and content go between the device and Atlassian, the service the person chose to use. The
  developer cannot access them.
- The OAuth token service handles a code or refresh token only for the length of the request.
- Images in READMEs and comments load from whatever https address their author used. The developer doesn't choose
  those hosts and receives nothing from them.
- No analytics, crash reporting, advertising or third-party data SDKs.

**This answer is true only while all of these hold.** Check them before each release:

1. The Worker stores and logs nothing: no KV, D1, R2 or log push, and Workers Logs/observability turned off.
2. No analytics or crash SDK is added, and `expo-updates` or `expo-insights` are not added without revisiting this.
3. There is no in-app feedback form that sends data to the developer.

Support email that people send from their own mail app is not collected by the app.
