import { Tabs } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { trackTabSwitched } from '@/lib/core-analytics';
import { useRoadState } from '@/lib/road/state';

type IconName = keyof typeof Ionicons.glyphMap;

function TabIcon({
  outlineName,
  filledName,
  focused,
  color,
  size,
}: {
  outlineName: IconName;
  filledName: IconName;
  focused: boolean;
  color: string;
  size: number;
}) {
  return (
    <Ionicons
      name={focused ? filledName : outlineName}
      size={size - 2}
      color={color}
    />
  );
}

function HapticTabButton(props: any) {
  return (
    <TouchableOpacity
      {...props}
      activeOpacity={0.7}
      onPress={(e) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        props.onPress?.(e);
      }}
    />
  );
}

const TAB_ROW_HEIGHT = 56;

const TAB_NAME_MAP: Record<string, 'home' | 'library' | 'profile'> = {
  index: 'home',
  library: 'library',
  profile: 'profile',
};

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = TAB_ROW_HEIGHT + insets.bottom;
  // Only a server-confirmed road renames the tabs; everyone else keeps Library / Home.
  const isRoad = useRoadState().response?.state === 'active';

  return (
    <Tabs
      initialRouteName="index"
      screenListeners={{
        focus: (e) => {
          const routeName = e.target?.split('-')[0] ?? '';
          const tab = TAB_NAME_MAP[routeName];
          if (tab) trackTabSwitched({ tab_name: tab });
        },
      }}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        tabBarButton: HapticTabButton,
        tabBarActiveTintColor: colors.accentLight,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: tabBarHeight,
          paddingBottom: insets.bottom,
          paddingTop: 4,
          borderRadius: 0,
          backgroundColor: colors.tabBarBg,
          borderTopWidth: 1,
          borderTopColor: colors.tabBarBorder,
          borderLeftWidth: 0,
          borderRightWidth: 0,
          borderBottomWidth: 0,
          elevation: 0,
        },
        tabBarItemStyle: {
          paddingVertical: 4,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
          letterSpacing: 0.3,
        },
      }}
    >
      <Tabs.Screen
        name="library"
        options={{
          title: isRoad ? 'Toolkit' : 'Library',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              outlineName={isRoad ? 'construct-outline' : 'book-outline'}
              filledName={isRoad ? 'construct' : 'book'}
              focused={focused}
              color={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: isRoad ? 'Road' : 'Home',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              outlineName={isRoad ? 'trail-sign-outline' : 'home-outline'}
              filledName={isRoad ? 'trail-sign' : 'home'}
              focused={focused}
              color={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon outlineName="person-outline" filledName="person" focused={focused} color={color} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
