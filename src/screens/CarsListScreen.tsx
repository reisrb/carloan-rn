import React, { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Animated, TextInput, RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Financing } from '../types';
import { financingService } from '../services/financingService';
import { sharingService } from '../services/sharingService';
import { supabase } from '../lib/supabase';
import { CarCard } from '../components/CarCard';
import { AddCarSheet } from '../components/AddCarSheet';
import { RootStackParamList, TAB_BAR_BOTTOM_OFFSET } from '../navigation';
import { showTabBar } from '../navigation/tabBarController';
import { FabPlus, TopPill, TopPillButton } from '../components/ui';
import { FadeInUp, SkeletonScreen } from '../components/animations';
import { adminService } from '../services/adminService';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const CarsListScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const [cars, setCars] = useState<Financing[]>([]);
  const [sharedCars, setSharedCars] = useState<Array<Financing & { shareId: string; permission: 'view' | 'edit'; ownerUsername?: string }>>([]);
  const [paidCounts, setPaidCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const scrollY = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    adminService.getMyProfile().then(p => setUsername(p?.username ?? null)).catch(() => null);
  }, []);

  const load = useCallback(async () => {
    const [ownData, sharedShares] = await Promise.all([
      financingService.getAll(),
      sharingService.getSharedWithMe(),
    ]);

    const allIds = [...ownData.map(f => f.id)];
    if (sharedShares.length > 0) allIds.push(...sharedShares.map(s => s.financingId));

    const counts: Record<string, number> = {};
    if (allIds.length > 0) {
      const { data: rows } = await supabase
        .from('payments')
        .select('installment_id, installments!inner(financing_id)')
        .in('installments.financing_id', allIds);
      for (const row of (rows as any[]) ?? []) {
        const fid = row.installments.financing_id;
        counts[fid] = (counts[fid] ?? 0) + 1;
      }
    }

    let sharedResult: Array<Financing & { shareId: string; permission: 'view' | 'edit'; ownerUsername?: string }> = [];
    if (sharedShares.length > 0) {
      const sharedIds = sharedShares.map(s => s.financingId);
      const sharedData = await financingService.getByIds(sharedIds);
      const sharedDataMap = sharedData.reduce((acc, f) => { acc[f.id] = f; return acc; }, {} as Record<string, Financing>);
      sharedResult = sharedShares
        .map(s => {
          const f = sharedDataMap[s.financingId];
          return f ? { ...f, shareId: s.id, permission: s.permission, ownerUsername: s.ownerUsername } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    setCars(ownData);
    setPaidCounts(counts);
    setSharedCars(sharedResult);
  }, []);

  useFocusEffect(useCallback(() => {
    showTabBar();
    setLoading(true);
    load().catch(() => null).finally(() => setLoading(false));
  }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    await load().catch(() => null);
    setRefreshing(false);
  };

  if (loading) {
    return <SkeletonScreen />;
  }

  const q = query.trim().toLowerCase();
  const matches = (f: Financing) => !q || [f.carName, f.brand, f.model].filter(Boolean).join(' ').toLowerCase().includes(q);
  const ownFiltered = cars.filter(matches);
  const sharedFiltered = sharedCars.filter(matches);
  const data = [
    { type: 'header', label: 'Meus carros' },
    ...ownFiltered.map(f => ({ type: 'own', car: f })),
    ...(cars.length === 0 ? [{ type: 'empty' }] : []),
    ...(sharedFiltered.length > 0 ? [{ type: 'shared-header', label: 'Compartilhados comigo' }] : []),
    ...sharedFiltered.map(f => ({ type: 'shared', car: f, shareId: f.shareId })),
  ];
  const titleScale = scrollY.interpolate({ inputRange: [0, 90], outputRange: [1, 0.78], extrapolate: 'clamp' });
  const titleShift = scrollY.interpolate({ inputRange: [0, 90], outputRange: [0, -10], extrapolate: 'clamp' });

  return (
    <View style={styles.container}>
      <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
        <View style={{ flex: 1 }} />
        <TopPill>
          <TopPillButton icon="search" label="Buscar carro" onPress={() => setSearching(v => !v)} />
          <TopPillButton icon="add" label="Adicionar carro" onPress={() => setShowAdd(true)} />
        </TopPill>
      </View>
      {searching && (
        <FadeInUp distance={6}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar carro"
          placeholderTextColor={theme.textSecondary}
          autoFocus
          autoCapitalize="none"
        />
        </FadeInUp>
      )}
      <Animated.FlatList
        data={data}
        keyExtractor={(item, idx) => ('car' in item ? item.car.id : `${item.type}-${idx}`)}
        contentContainerStyle={[{ paddingTop: 8, paddingBottom: TAB_BAR_BOTTOM_OFFSET + 80 }, contentStyle]}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.text} />}
        renderItem={({ item, index }: any) => {
          if (item.type === 'header') return (
            <Animated.View style={{ transform: [{ scale: titleScale }, { translateY: titleShift }], transformOrigin: 'left center' } as any}>
              <Text style={styles.title}>{username ? `Olá, ${username}` : 'Olá'}</Text>
              <Text style={styles.subtitle}>Seus carros</Text>
            </Animated.View>
          );
          if (item.type === 'shared-header') return (
            <FadeInUp index={index}><Text style={[styles.title, { fontSize: 18, marginTop: 20 }]}>{item.label}</Text></FadeInUp>
          );
          if (item.type === 'empty') {
            return (
              <FadeInUp index={1}><View style={styles.empty}>
                <Ionicons name="car-sport-outline" size={56} color={theme.textTertiary} />
                <Text style={styles.emptyTitle}>Nenhum carro</Text>
                <Text style={styles.emptySub}>Toque em + para adicionar seu veículo.</Text>
              </View></FadeInUp>
            );
          }
          const isReadOnly = item.type === 'shared' && item.car.permission === 'view';
          const ownerUsername: string | undefined = item.type === 'shared' ? item.car.ownerUsername : undefined;
          return (
            <FadeInUp index={index}>
            <CarCard
              car={item.car}
              paidCount={paidCounts[item.car.id] ?? 0}
              ownerUsername={ownerUsername}
              onPress={() => navigation.navigate('CarHub', { financingId: item.car.id, readOnly: isReadOnly, ownerUsername })}
            />
            </FadeInUp>
          );
        }}
      />

      <FabPlus bottom={TAB_BAR_BOTTOM_OFFSET + 16} onPress={() => setShowAdd(true)} />

      <AddCarSheet visible={showAdd} onClose={() => setShowAdd(false)} onCreated={() => { setShowAdd(false); load().catch(() => null); }} />
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  searchInput: {
    marginHorizontal: 16, marginTop: 8, marginBottom: 4, backgroundColor: theme.card,
    borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, fontSize: 16, color: theme.text,
  },
  title: { fontSize: 36, fontWeight: '800', letterSpacing: -0.6, color: theme.text, marginHorizontal: 16 },
  subtitle: { fontSize: 17, fontWeight: '600', color: theme.textSecondary, marginHorizontal: 16, marginTop: 2, marginBottom: 16 },
  empty: { alignItems: 'center', gap: 10, marginTop: 80, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: theme.text },
  emptySub: { fontSize: 14, color: theme.textSecondary, textAlign: 'center', lineHeight: 20 },
});
