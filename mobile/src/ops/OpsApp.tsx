import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NotificationsScreen } from '../common/NotificationsScreen';
import { useSession } from '../session/session';
import { headerOptions, tab } from '../ui/navigation';
import { AdminApp } from './admin/AdminApp';
import { DriverHome } from './DriverHome';
import './tracker';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();
const DriverTabs = () => (
  <Tabs.Navigator screenOptions={headerOptions}>
    <Tabs.Screen name="Trip" component={DriverHome} options={tab('My trip', 'bus-outline')} />
    <Tabs.Screen name="Notifications" component={NotificationsScreen} options={tab('Alerts', 'notifications-outline')} />
  </Tabs.Navigator>
);

export default function OpsApp() {
  const { session } = useSession();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {session?.role === 'driver' ? <Stack.Screen name="Driver" component={DriverTabs} /> : <Stack.Screen name="Admin" component={AdminApp} />}
    </Stack.Navigator>
  );
}
