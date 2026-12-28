import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Animated, Platform, Pressable } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme, useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme } from '../theme';
import { CarProvider, useCar } from '../contexts/CarContext';
import { CarsListScreen } from '../screens/CarsListScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { CarInfoScreen } from '../screens/CarInfoScreen';
import { ExpensesScreen } from '../screens/ExpensesScreen';
import { FinancingScreen } from '../screens/FinancingScreen';
import { MaintenanceScreen } from '../screens/MaintenanceScreen';
import { AccessoriesScreen } from '../screens/AccessoriesScreen';
import { InstallmentListScreen } from '../screens/InstallmentListScreen';
import { InstallmentDetailScreen } from '../screens/InstallmentDetailScreen';
import { EditCarScreen } from '../screens/EditCarScreen';
import { CarDetailsScreen } from '../screens/CarDetailsScreen';
import { MonthlyExpensesScreen } from '../screens/MonthlyExpensesScreen';
import { IpvaScreen } from '../screens/IpvaScreen';
import { LicensingScreen } from '../screens/LicensingScreen';
import { FuelScreen } from '../screens/FuelScreen';
import { ReportScreen } from '../screens/ReportScreen';
import { SimulationScreen } from '../screens/SimulationScreen';
import { tabBarProgress, tabBarVisible } from './tabBarController';
import { haptic, materialStyle, PressableScale } from '../components/ui';
import { IOS_EASING, useReducedMotion } from '../components/animations';

export type RootStackParamList = {
  Home: undefined;
  CarHub: { financingId: string; readOnly?: boolean; ownerUsername?: string };
  Installments: { financingId: string; readOnly?: boolean };
  InstallmentDetail: { financingId: string; installmentId: string; readOnly?: boolean };
  EditCar: { financingId: string };
  CarDetails: { financingId: string; readOnly?: boolean; ownerUsername?: string };
  MonthlyExpenses: { financingId: string; readOnly?: boolean };
  Ipva: {
    financingId: string; readOnly?: boolean; startCreate?: boolean;
    /** Prefill for a new year from the FIPE estimate (editable). */
    createYear?: number; createTotal?: number; createEstimated?: boolean;
  };
  Licensing: {
    financingId: string; readOnly?: boolean; startCreate?: boolean;
    /** Prefill for a new year from the estimate (editable). */
    createYear?: number; createAmount?: number; createEstimated?: boolean;
  };
  Fuel: { financingId: string; readOnly?: boolean; currentKm?: number };
  Report: { financingId: string };
  Simulation: { financingId: string };
};

export type HomeTabParamList = {
  Carros: undefined;
  Perfil: undefined;
};

export type CarHubTabParamList = {
  Infos: undefined;
  Total: undefined;
  Financiamento: undefined;
  Manutencao: undefined;
  Acessorios: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const HomeTab = createBottomTabNavigator<HomeTabParamList>();
const HubTab = createBottomTabNavigator<CarHubTabParamList>();

type IconPair = [React.ComponentProps<typeof Ionicons>['name'], React.ComponentProps<typeof Ionicons>['name']];

const TAB_ICONS: Record<string, IconPair> = {
  Carros:        ['home', 'home-outline'],
  Perfil:        ['person', 'person-outline'],
  Infos:         ['home', 'home-outline'],
  Total:         ['card', 'card-outline'],
  Financiamento: ['wallet', 'wallet-outline'],
  Manutencao:    ['construct', 'construct-outline'],
  Acessorios:    ['pricetags', 'pricetags-outline'],
};

const TAB_LABELS: Record<string, string> = {
  Carros:        'Início',
  Perfil:        'Perfil',
  Infos:         'Início',
  Total:         'Gastos',
  Financiamento: 'Financiamento',
  Manutencao:    'Manutenção',
  Acessorios:    'Acessórios',
};

export const TAB_BAR_HEIGHT = 64;
export const TAB_BAR_MARGIN = 16;
export const TAB_BAR_BOTTOM_OFFSET = TAB_BAR_HEIGHT + TAB_BAR_MARGIN * 2;

/** Short fade + 10px rise replayed on focus, so tab switches feel fluid. */
const ScreenEntrance: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const reduced = useReducedMotion();
  const progress = React.useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useFocusEffect(React.useCallback(() => {
    if (reduced) { progress.setValue(1); return; }
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1, duration: 280, easing: IOS_EASING, useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, progress]));
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  return (
    <Animated.View style={[{ flex: 1 }, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
};

function withEntrance<P extends object>(Component: React.ComponentType<P>): React.FC<P> {
  const Wrapped: React.FC<P> = (props) => (
    <ScreenEntrance>
      <Component {...props} />
    </ScreenEntrance>
  );
  return Wrapped;
}

const CarsListTab = withEntrance(CarsListScreen);
const ProfileTab = withEntrance(ProfileScreen);
const CarInfoTab = withEntrance(CarInfoScreen);
const ExpensesTab = withEntrance(ExpensesScreen);
const FinancingTab = withEntrance(FinancingScreen);
const MaintenanceTab = withEntrance(MaintenanceScreen);
const AccessoriesTab = withEntrance(AccessoriesScreen);

/** Tab icon with a small spring pop when it becomes focused. */
const TabIcon: React.FC<{
  name: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  focused: boolean;
}> = ({ name, color, focused }) => {
  const reduced = useReducedMotion();
  const scale = React.useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!focused || reduced) return;
    scale.setValue(0.82);
    const anim = Animated.spring(scale, {
      toValue: 1, useNativeDriver: true, speed: 24, bounciness: 10,
    });
    anim.start();
    return () => anim.stop();
  }, [focused, reduced, scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Ionicons name={name} size={20} color={color} />
    </Animated.View>
  );
};

/**
 * One tab: only the active tab shows its label, whole and unabbreviated,
 * inside a content-sized pill (icon + name side by side, small font so
 * even "Financiamento" fits with breathing room). Inactive tabs show
 * only the icon, keeping a comfortable touch area. The active slot
 * expands with a spring while the others give up space.
 */
const TabItem: React.FC<{
  label: string;
  activeIcon: React.ComponentProps<typeof Ionicons>['name'];
  inactiveIcon: React.ComponentProps<typeof Ionicons>['name'];
  focused: boolean;
  activeFlex: number;
  theme: Theme;
  styles: ReturnType<typeof makeTabStyles>;
  onPress: () => void;
}> = ({ label, activeIcon, inactiveIcon, focused, activeFlex, theme, styles, onPress }) => {
  const reduced = useReducedMotion();
  const flex = React.useRef(new Animated.Value(focused ? activeFlex : 1)).current;
  const labelOpacity = React.useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      flex.setValue(focused ? activeFlex : 1);
      labelOpacity.setValue(focused ? 1 : 0);
      return;
    }
    const anims = [
      Animated.spring(flex, {
        toValue: focused ? activeFlex : 1, useNativeDriver: false, speed: 22, bounciness: 4,
      }),
      Animated.timing(labelOpacity, {
        toValue: focused ? 1 : 0, duration: 180, delay: focused ? 70 : 0,
        easing: IOS_EASING, useNativeDriver: true,
      }),
    ];
    anims.forEach(a => a.start());
    return () => anims.forEach(a => a.stop());
  }, [focused, activeFlex, reduced, flex, labelOpacity]);

  const color = focused ? theme.text : theme.textSecondary;
  return (
    <Animated.View style={{ flexGrow: flex, flexBasis: 0 }}>
      <Pressable
        style={({ pressed }) => [styles.tab, pressed && { transform: [{ scale: 0.94 }] }]}
        onPress={onPress}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: focused }}
      >
        <View style={[styles.tabPill, focused && styles.tabPillActive]}>
          <TabIcon name={focused ? activeIcon : inactiveIcon} color={color} focused={focused} />
          {focused && (
            <Animated.Text
              style={[styles.label, { color, opacity: labelOpacity }]}
              numberOfLines={1}
            >
              {label}
            </Animated.Text>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
};

const FloatingTabBar: React.FC<BottomTabBarProps> = ({ state, navigation }) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeTabStyles(theme), [theme]);
  const [tabVisible, setTabVisible] = useState(true);
  // Active slot grows enough for icon + longest label ("Financiamento"
  // at the small label font) while inactive icons keep >= ~50px touch.
  const activeFlex = state.routes.length >= 5 ? 2.6 : 1.4;

  useEffect(() => {
    const id = tabBarVisible.addListener(({ value }) => setTabVisible(value > 0.05));
    return () => tabBarVisible.removeListener(id);
  }, []);

  const borderRadius = tabBarProgress.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const marginH = tabBarProgress.interpolate({ inputRange: [0, 1], outputRange: [TAB_BAR_MARGIN, 0] });
  const marginB = tabBarProgress.interpolate({ inputRange: [0, 1], outputRange: [TAB_BAR_MARGIN + insets.bottom, insets.bottom] });
  const shadowOpacity = tabBarProgress.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.04] });
  const shadowRadius = tabBarProgress.interpolate({ inputRange: [0, 1], outputRange: [24, 4] });

  return (
    <Animated.View style={[
      styles.bar,
      {
        borderRadius,
        marginHorizontal: marginH,
        marginBottom: marginB,
        shadowOpacity,
        shadowRadius,
        backgroundColor: theme.material,
        borderColor: theme.border,
        opacity: tabBarVisible,
      },
      materialStyle,
    ]} pointerEvents={tabVisible ? 'box-none' : 'none'}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const [activeIcon, inactiveIcon] = TAB_ICONS[route.name] ?? ['ellipse', 'ellipse-outline'];
        const label = TAB_LABELS[route.name] ?? route.name;
        return (
          <TabItem
            key={route.key}
            label={label}
            activeIcon={activeIcon}
            inactiveIcon={inactiveIcon}
            focused={focused}
            activeFlex={activeFlex}
            theme={theme}
            styles={styles}
            onPress={() => {
              haptic();
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
            }}
          />
        );
      })}
    </Animated.View>
  );
};

const HomeTabs = () => (
  <HomeTab.Navigator tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false }}>
    <HomeTab.Screen name="Carros" component={CarsListTab} />
    <HomeTab.Screen name="Perfil" component={ProfileTab} />
  </HomeTab.Navigator>
);

const CarHubHeader: React.FC = () => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { car, financingId, readOnly } = useCar();
  const styles = useMemo(() => makeHeaderStyles(theme), [theme]);
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 4 }]}>
      <PressableScale onPress={() => navigation.goBack()} style={[styles.circleBtn, materialStyle as any]} accessibilityLabel="Voltar">
        <Ionicons name="chevron-back" size={24} color={theme.text} />
      </PressableScale>
      <Text style={styles.title} numberOfLines={1}>{car?.carName ?? 'Carro'}</Text>
      {!readOnly ? (
        <PressableScale
          onPress={() => navigation.navigate('EditCar', { financingId })}
          style={[styles.circleBtn, materialStyle as any]} accessibilityLabel="Editar carro"
        >
          <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
        </PressableScale>
      ) : <View style={{ width: 40 }} />}
    </View>
  );
};

const CarHubTabs = () => (
  <HubTab.Navigator tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false }}>
    <HubTab.Screen name="Infos" component={CarInfoTab} />
    <HubTab.Screen name="Total" component={ExpensesTab} />
    <HubTab.Screen name="Financiamento" component={FinancingTab} />
    <HubTab.Screen name="Manutencao" component={MaintenanceTab} />
    <HubTab.Screen name="Acessorios" component={AccessoriesTab} />
  </HubTab.Navigator>
);

const CarHubScreen: React.FC = () => {
  const theme = useTheme();
  const route = useRoute<RouteProp<RootStackParamList, 'CarHub'>>();
  const { financingId, readOnly, ownerUsername } = route.params;
  return (
    <CarProvider financingId={financingId} readOnly={readOnly} ownerUsername={ownerUsername}>
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <CarHubHeader />
        <CarHubTabs />
      </View>
    </CarProvider>
  );
};

export const AppNavigator = () => {
  const theme = useTheme();
  const statusBarStyle = theme.dark ? 'light' as const : 'dark' as const;
  const navTheme = useMemo(() => {
    const base = theme.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.primary,
        background: theme.bg,
        card: theme.card,
        text: theme.text,
        border: theme.border,
        notification: theme.danger,
      },
    };
  }, [theme]);
  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false, statusBarStyle, animation: 'slide_from_right', animationDuration: 300, gestureEnabled: true, fullScreenGestureEnabled: true }}>
        <Stack.Screen name="Home" component={HomeTabs} />
        <Stack.Screen name="CarHub" component={CarHubScreen} />
        <Stack.Screen name="Installments" component={InstallmentListScreen} />
        <Stack.Screen name="InstallmentDetail" component={InstallmentDetailScreen} />
        <Stack.Screen name="EditCar" component={EditCarScreen} />
        <Stack.Screen name="CarDetails" component={CarDetailsScreen} />
        <Stack.Screen name="MonthlyExpenses" component={MonthlyExpensesScreen} />
        <Stack.Screen name="Ipva" component={IpvaScreen} />
        <Stack.Screen name="Licensing" component={LicensingScreen} />
        <Stack.Screen name="Fuel" component={FuelScreen} />
        <Stack.Screen name="Report" component={ReportScreen} />
        <Stack.Screen name="Simulation" component={SimulationScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const makeTabStyles = (theme: Theme) => StyleSheet.create({
  bar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    height: TAB_BAR_HEIGHT,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
    overflow: Platform.OS === 'android' ? 'hidden' : 'visible',
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, paddingVertical: 6 },
  tabPill: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 999, paddingHorizontal: 13, paddingVertical: 10,
    maxWidth: '100%', overflow: 'hidden',
  },
  tabPillActive: { backgroundColor: theme.cardElevated },
  label: { fontSize: 10.5, fontWeight: '700', letterSpacing: -0.1 },
});

const makeHeaderStyles = (theme: Theme) => StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8,
    backgroundColor: theme.bg,
  },
  circleBtn: {
    width: 40, height: 40, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.material, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border,
  },
  title: { flex: 1, fontSize: 17, fontWeight: '800', color: theme.text, textAlign: 'center' },
});
