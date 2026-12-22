/* eslint-disable @typescript-eslint/no-require-imports */
import { registerRootComponent } from 'expo';
import { createElement, type ComponentType } from 'react';
import App from './src/App';

// Written as inline requires so each release bundle contains only its own app.
// The ops import also registers the background GPS task, which Android may run
// without opening a screen.
let Home: ComponentType;
if (process.env.EXPO_PUBLIC_APP_VARIANT === 'ops') Home = require('./src/ops/OpsApp').default;
else Home = require('./src/rider/RiderApp').default;

registerRootComponent(() => createElement(App, { Home }));
