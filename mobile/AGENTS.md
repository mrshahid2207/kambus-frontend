# mobile

Expo and React Native change every release. Check the installed version in `package.json` and its docs at `https://docs.expo.dev/versions/v<major>.0.0/` before using an Expo API.

- Two apps from one project. `EXPO_PUBLIC_APP_VARIANT` is `rider` (default) or `ops`. Rider code must not import from `src/ops`.
- Navigation is React Navigation (not Expo Router), so each release bundle holds only its own app.
- `android/` and `ios/` are generated. Change native behaviour in `app.config.ts`.
- Install native libraries with `npx expo install`.
- Run `npm run typecheck && npm run lint && npm test` before finishing.
