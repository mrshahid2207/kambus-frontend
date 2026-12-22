import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NotificationsScreen } from '../common/NotificationsScreen';
import { useSession } from '../session/session';
import { headerOptions, tab } from '../ui/navigation';
import { ParentAccount, ParentHistory, ParentHome } from './ParentScreens';
import { StopChangeScreen } from './StopChangeScreen';
import { StudentHome } from './StudentHome';
import { ComplaintScreen, MessagesScreen, PassScreen, ProfileScreen } from './StudentScreens';

export type RiderStack = {
  Tabs: undefined;
  Pass: undefined;
  Complaint: undefined;
  Messages: undefined;
  StopChange: { studentId?: number } | undefined;
};
const Stack = createNativeStackNavigator<RiderStack>();
const Tabs = createBottomTabNavigator();

const StudentTabs = () => (
  <Tabs.Navigator screenOptions={headerOptions}>
    <Tabs.Screen name="Home" component={StudentHome} options={tab('My bus', 'bus-outline')} />
    <Tabs.Screen name="Notifications" component={NotificationsScreen} options={tab('Alerts', 'notifications-outline')} />
    <Tabs.Screen name="Profile" component={ProfileScreen} options={tab('Profile', 'person-outline')} />
  </Tabs.Navigator>
);
const ParentTabs = () => (
  <Tabs.Navigator screenOptions={headerOptions}>
    <Tabs.Screen name="Children" component={ParentHome} options={tab('Children', 'people-outline')} />
    <Tabs.Screen name="History" component={ParentHistory} options={tab('Trips', 'time-outline')} />
    <Tabs.Screen name="Notifications" component={NotificationsScreen} options={tab('Alerts', 'notifications-outline')} />
    <Tabs.Screen name="Account" component={ParentAccount} options={tab('Account', 'person-outline')} />
  </Tabs.Navigator>
);

export default function RiderApp() {
  const { session } = useSession();
  return (
    <Stack.Navigator screenOptions={headerOptions}>
      <Stack.Screen name="Tabs" component={session?.role === 'parent' ? ParentTabs : StudentTabs} options={{ headerShown: false }} />
      <Stack.Screen name="Pass" component={PassScreen} options={{ title: 'My pass' }} />
      <Stack.Screen name="Complaint" component={ComplaintScreen} options={{ title: 'Report a problem' }} />
      <Stack.Screen name="Messages" component={MessagesScreen} options={{ title: 'Messages' }} />
      <Stack.Screen name="StopChange" component={StopChangeScreen} options={{ title: 'Change stop' }} />
    </Stack.Navigator>
  );
}
