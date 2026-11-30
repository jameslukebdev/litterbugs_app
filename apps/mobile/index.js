import { registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';

import App from './App';
// Street sweep route recording must be registered before the app renders (background wake-ups).
import './lib/sweepTracking';

SplashScreen.preventAutoHideAsync().catch((error) => {
  console.log('Splash screen hold error:', error);
});

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
