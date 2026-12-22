import { DefaultTheme, Theme } from '@react-navigation/native';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { Icon, IconName } from './kit';
import { C, F } from './theme';

export const navTheme: Theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, card: C.surface, text: C.navy, border: C.line, primary: C.navy } };
export const headerOptions = { headerTitleStyle: { fontFamily: F.semi, fontSize: 18 }, headerTintColor: C.navy, headerShadowVisible: false } as const;
export const tab = (title: string, icon: IconName, extra?: BottomTabNavigationOptions): BottomTabNavigationOptions => ({
  title,
  tabBarIcon: ({ color }) => <Icon name={icon} size={21} color={color} />,
  tabBarLabelStyle: { fontFamily: F.semi, fontSize: 11, lineHeight: 14 },
  tabBarIconStyle: { height: 23 },
  ...extra,
});
