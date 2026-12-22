# Age rating answers

Expected result: **4+**. Source: [Age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/).

`store.config.js` sets the content answers. EAS Metadata's documented schema has no fields for the in-app controls
and capabilities, so set these by hand in App Store Connect > App Information > Age Ratings:

| Question | Answer | Why |
| --- | --- | --- |
| Parental controls | No | None |
| Age assurance | No | None |
| Unrestricted web access | No | No address bar or browser. Links open in the system browser view. Judgement call: "Yes" would make the app 16+ |
| User-generated content | Yes | Comments and snippets written by workspace members. Cautious reading; does not raise the rating |
| Messaging and chat | Yes | Pull request and commit comments. Cautious reading; does not raise the rating |
| Social media | No | No feed, no discovery, no amplification. "Yes" would make the app 13+ |
| Advertising | No | None |
| Every content descriptor | None | A developer tool |
| Made for Kids / override | Not applicable | |
