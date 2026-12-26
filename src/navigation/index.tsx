import React, { useEffect, useMemo, useState } from 'react';
import { View, TouchableOpacity, Text, StyleSheet, Animated, Platform, Pressable } from 'react-native';
import { NavigationContainer, DarkTheme, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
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
import { FuelScreen } from '../screens/FuelScreen';
import { ReportScreen } from '../screens/ReportScreen';
import { SimulationScreen } from '../screens/SimulationScreen';
import { tabBarProgress, tabBarVisible } from './tabBarController';
import { haptic, materialStyle } from '../components/ui';

export type RootStackParamList = {
  Home: undefined;
  CarHub: { financingId: string; readOnly?: boolean; ownerUsername?: string };
  Installments: { financingId: string; readOnly?: boolean };
  InstallmentDetail: { financingId: string; installmentId: string; readOnly?: boolean };
  EditCar: { financingId: string };
  CarDetails: { financingId: string; readOnly?: boolean; ownerUsername?: string };
  MonthlyExpenses: { financingId: string; readOnly?: boolean };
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
  Financiamento: 'Financ.',
  Manutencao:    'Manutenções',
  Acessorios:    'Acessórios',
};

export const TAB_BAR_HEIGHT = 64;
export const TAB_BAR_MARGIN = 16;
export const TAB_BAR_BOTTOM_OFFSET = TAB_BAR_HEIGHT + TAB_BAR_MARGIN * 2;

const FloatingTabBar: React.FC<BottomTabBarProps> = ({ state, navigation }) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeTabStyles(theme), [theme]);
  const [tabVisible, setTabVisible] = useState(true);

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
        const color = focused ? theme.text : theme.textSecondary;

        return (
          <Pressable
            key={route.key}
            style={({ pressed }) => [styles.tab, pressed && { transform: [{ scale: 0.94 }] }]}
            onPress={() => {
              haptic();
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
            }}
          >
            <View style={[styles.tabPill, focused && { backgroundColor: '#2C2C2E' }]}>
              <Ionicons name={focused ? activeIcon : inactiveIcon} size={21} color={color} />
              <Text style={[styles.label, { color }]} numberOfLines={1}>{label}</Text>
            </View>
          </Pressable>
        );
      })}
    </Animated.View>
  );
};

const HomeTabs = () => (
  <HomeTab.Navigator tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false }}>
    <HomeTab.Screen name="Carros" component={CarsListScreen} />
    <HomeTab.Screen name="Perfil" component={ProfileScreen} />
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
      <TouchableOpacity onPress={() => { haptic(); navigation.goBack(); }} style={[styles.circleBtn, materialStyle]} accessibilityLabel="Voltar">
        <Ionicons name="chevron-back" size={24} color={theme.text} />
      </TouchableOpacity>
      <Text style={styles.title} numberOfLines={1}>{car?.carName ?? 'Carro'}</Text>
      {!readOnly ? (
        <TouchableOpacity
          onPress={() => { haptic(); navigation.navigate('EditCar', { financingId }); }}
          style={[styles.circleBtn, materialStyle]} accessibilityLabel="Editar carro"
        >
          <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
        </TouchableOpacity>
      ) : <View style={{ width: 40 }} />}
    </View>
  );
};

const CarHubTabs = () => (
  <HubTab.Navigator tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false }}>
    <HubTab.Screen name="Infos" component={CarInfoScreen} />
    <HubTab.Screen name="Total" component={ExpensesScreen} />
    <HubTab.Screen name="Financiamento" component={FinancingScreen} />
    <HubTab.Screen name="Manutencao" component={MaintenanceScreen} />
    <HubTab.Screen name="Acessorios" component={AccessoriesScreen} />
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
  const statusBarStyle = 'light' as const;
  return (
    <NavigationContainer theme={DarkTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false, statusBarStyle, animation: 'slide_from_right', gestureEnabled: true, fullScreenGestureEnabled: true }}>
        <Stack.Screen name="Home" component={HomeTabs} />
        <Stack.Screen name="CarHub" component={CarHubScreen} />
        <Stack.Screen name="Installments" component={InstallmentListScreen} />
        <Stack.Screen name="InstallmentDetail" component={InstallmentDetailScreen} />
        <Stack.Screen name="EditCar" component={EditCarScreen} />
        <Stack.Screen name="CarDetails" component={CarDetailsScreen} />
        <Stack.Screen name="MonthlyExpenses" component={MonthlyExpensesScreen} />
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
  tab: { flex: 1, alignItems: 'stretch', justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 6 },
  tabPill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 999, paddingHorizontal: 2 },
  label: { fontSize: 11, fontWeight: '700' },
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
