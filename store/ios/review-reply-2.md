Hello App Review team,

Thank you for the detailed feedback. We have addressed both points in build 1.0 (4).

**Guideline 5.1.2 – App Tracking Transparency**
The Google consent dialog you saw was shown after "Ask App Not to Track" was selected. This was our mistake. In build 4:
- The ATT prompt is shown first.
- If the user selects "Ask App Not to Track", the app no longer shows the Google consent dialog, and every ad request is sent as non-personalized (npa=1). No identifiers or cookies are used for tracking.
- The consent dialog (EEA/UK only, required by Google for GDPR) is shown only when the user has allowed tracking.
The app has no web content of its own and sets no cookies itself; the only ads are optional rewarded videos from Google AdMob.

**Guideline 4.3(a) – Spam**
Şehir Taksi is an original app written from scratch by our team (Kahramanapp). It is not a template, a reskin, or a copy of another app, and we have not submitted any similar app under this or any other account.

What makes it different from other taxi games:
- **Real Turkish cities, street by street.** The map is not a fictional city. We built our own data pipeline that turns OpenStreetMap data into a drivable 3D city: every real street, one-way rule, building footprint, park and landmark in Gaziantep (more than 550 real pickup points such as Gaziantep Castle, Zeugma Mosaic Museum and Bakırcılar Bazaar). The same pipeline prepares all 81 provinces of Türkiye, which will be added as free updates.
- **Real navigation.** Passengers ask to go to real places by name; routes are computed on the real road network with A* and respect one-way streets.
- **Our own engine code.** Built with Three.js and TypeScript: our own tile streaming, vehicle physics, traffic AI, day/night cycle, garage and mission system. All 3D models are made by us or come from openly licensed sources credited in the app.

In short, it is a way to learn and explore real Turkish cities by driving a taxi through them, which we believe is a unique concept on the App Store.

If anything is still unclear, we would be happy to answer or provide more information.

Best regards,
Kahramanapp
