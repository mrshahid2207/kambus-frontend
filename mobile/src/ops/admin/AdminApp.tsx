import { useNavigation } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ComponentType } from 'react';
import { View } from 'react-native';
import { AccountCard } from '../../common/AccountCard';
import { NotificationsScreen } from '../../common/NotificationsScreen';
import { useSession } from '../../session/session';
import { IconName, Page, T, Tile } from '../../ui/kit';
import { headerOptions, tab } from '../../ui/navigation';
import { AnnounceScreen, BusChangesScreen } from './Announce';
import { AssistantScreen } from './Assistant';
import { AlertsScreen, DashboardScreen, LiveMapScreen } from './Dashboard';
import { BusesScreen, DriversScreen, ParentsScreen, RoutesScreen, StopsScreen, StudentsScreen } from './Fleet';
import { AdminsScreen, CampusesScreen } from './Platform';
import { SearchScreen, TodayScreen } from './Overview';
import { AdminMessagesScreen, ComplaintsScreen, LogsScreen, SessionsScreen, StopRequestsScreen } from './Requests';

interface Section { name: string; title: string; icon: IconName; screen: ComponentType<never>; feature?: string; superAdmin?: boolean }
const GROUPS: { title: string; sections: Section[] }[] = [
  { title: 'Fleet and people', sections: [
    { name: 'Buses', title: 'Buses', icon: 'bus-outline', screen: BusesScreen },
    { name: 'Drivers', title: 'Drivers', icon: 'person-outline', screen: DriversScreen },
    { name: 'Students', title: 'Students', icon: 'school-outline', screen: StudentsScreen },
    { name: 'Parents', title: 'Parents', icon: 'people-outline', screen: ParentsScreen },
    { name: 'Routes', title: 'Routes', icon: 'git-branch-outline', screen: RoutesScreen },
    { name: 'Stops', title: 'Stops', icon: 'location-outline', screen: StopsScreen },
  ] },
  { title: 'Requests', sections: [
    { name: 'StopRequests', title: 'Stop changes', icon: 'swap-horizontal-outline', screen: StopRequestsScreen, feature: 'temporary_stop_change' },
    { name: 'Messages', title: 'Messages', icon: 'chatbubbles-outline', screen: AdminMessagesScreen, feature: 'student_to_admin_query' },
    { name: 'Complaints', title: 'Complaints', icon: 'flag-outline', screen: ComplaintsScreen },
  ] },
  { title: 'Operations', sections: [
    { name: 'Today', title: 'Bus status today', icon: 'today-outline', screen: TodayScreen },
    { name: 'Search', title: 'Search everything', icon: 'search-outline', screen: SearchScreen },
    { name: 'Announce', title: 'Announcements', icon: 'megaphone-outline', screen: AnnounceScreen, feature: 'admin_broadcasts' },
    { name: 'BusChanges', title: 'Bus changes', icon: 'repeat-outline', screen: BusChangesScreen as ComponentType<never> },
    { name: 'Logs', title: 'Logs', icon: 'list-outline', screen: LogsScreen },
    { name: 'Sessions', title: 'Signed in', icon: 'phone-portrait-outline', screen: SessionsScreen },
    { name: 'Notifications', title: 'My notifications', icon: 'notifications-outline', screen: NotificationsScreen },
  ] },
  { title: 'Platform', sections: [
    { name: 'Campuses', title: 'Campuses', icon: 'business-outline', screen: CampusesScreen, superAdmin: true },
    { name: 'Admins', title: 'Admins', icon: 'key-outline', screen: AdminsScreen, superAdmin: true },
  ] },
];

function useSections() {
  const { has, session } = useSession();
  return GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => (!s.feature || has(s.feature)) && (!s.superAdmin || session?.role === 'super_admin')) })).filter((g) => g.sections.length);
}
function MenuScreen() {
  const nav = useNavigation<{ navigate: (s: string) => void }>();
  return (
    <Page>
      {useSections().map((g) => (
        <View key={g.title} style={{ gap: 10 }}>
          <T semi>{g.title}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{g.sections.map((s) => <Tile key={s.name} icon={s.icon} title={s.title} onPress={() => nav.navigate(s.name)} />)}</View>
        </View>
      ))}
      <AccountCard />
    </Page>
  );
}
const Tabs = createBottomTabNavigator();
const AdminTabs = () => (
  <Tabs.Navigator screenOptions={headerOptions}>
    <Tabs.Screen name="Dashboard" component={DashboardScreen} options={tab('Today', 'speedometer-outline')} />
    <Tabs.Screen name="LiveMap" component={LiveMapScreen} options={tab('Live map', 'map-outline')} />
    <Tabs.Screen name="Alerts" component={AlertsScreen} options={tab('Alerts', 'alert-circle-outline')} />
    <Tabs.Screen name="Assistant" component={AssistantScreen} options={tab('Assistant', 'mic-outline')} />
    <Tabs.Screen name="Menu" component={MenuScreen} options={tab('Manage', 'grid-outline')} />
  </Tabs.Navigator>
);
const Stack = createNativeStackNavigator();
export function AdminApp() {
  const groups = useSections();
  return (
    <Stack.Navigator screenOptions={headerOptions}>
      <Stack.Screen name="Tabs" component={AdminTabs} options={{ headerShown: false }} />
      {groups.flatMap((g) => g.sections).map((s) => <Stack.Screen key={s.name} name={s.name} component={s.screen as ComponentType} options={{ title: s.title }} />)}
    </Stack.Navigator>
  );
}
