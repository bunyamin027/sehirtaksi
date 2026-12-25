Hello App Review team,

Thank you for pointing this out. You were right: in build 1.0 (4) the App Tracking Transparency request did not appear.

Cause: the app requested permission during launch, before iOS considered the app active, so the system returned without showing the prompt. In that case build 4 treated the user as not having given permission and requested only non-personalized ads.

Fixed in build 1.0 (5):
- The request is now made once the app is active, so the prompt appears on the first screen after a fresh install.
- The Google Mobile Ads SDK is initialized only after the user has answered the prompt.
- If the user selects "Ask App Not to Track", no Google consent dialog is shown and only non-personalized ads are requested.

The attached screen recording was captured on a physical iPhone 13 from a fresh install. It shows the app being installed, the first launch, the App Tracking Transparency request on the first screen, and the gameplay that follows. The recorded copy was built from the same source code as build 1.0 (5); the only differences are that it uses Google's test ads and writes diagnostic log lines.

Best regards,
Kahramanapp
