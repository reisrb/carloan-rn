import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { useCar } from '../contexts/CarContext';
import { imageService } from '../services/imageService';
import { fuelService } from '../services/fuelService';
import { fuelCalculator } from '../services/fuelCalculator';
import { FuelFillup } from '../types';
import { RootStackParamList, TAB_BAR_BOTTOM_OFFSET } from '../navigation';
import { FabPlus, PressableScale, RoadRail, StatusPill } from '../components/ui';
import { CountUpText, FadeInUp, SkeletonScreen } from '../components/animations';
import { UpdateKmSheet } from '../components/UpdateKmSheet';
import { maintenanceService } from '../services/maintenanceService';
import { Maintenance } from '../types';
import { formatDate } from '../utils/date';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const CarInfoScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const navigation = useNavigation<Nav>();
  const { financingId, readOnly, ownerUsername, car, loading, reload } = useCar();

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [fuel, setFuel] = useState<FuelFillup[]>([]);
  const [maintenances, setMaintenances] = useState<Maintenance[]>([]);
  const [showKmSheet, setShowKmSheet] = useState(false);

  useFocusEffect(useCallback(() => {
    reload().catch(() => null);
    fuelService.listByCar(financingId).then(setFuel).catch(() => null);
    maintenanceService.listByCar(financingId).then(setMaintenances).catch(() => null);
  }, [financingId, reload]));

  useEffect(() => {
    let active = true;
    if (car?.carPhotoPath) {
      imageService.getOrCachePhoto(car.carPhotoPath).then(url => { if (active) setPhotoUrl(url); });
    } else {
      setPhotoUrl(null);
    }
    return () => { active = false; };
  }, [car?.carPhotoPath]);

  if (loading) return <SkeletonScreen />;
  if (!car) {
    return (
      <View style={[styles.container, styles.center]}>
        <Text style={{ color: theme.textSecondary }}>Carro não encontrado</Text>
      </View>
    );
  }

  const lastConsumption = fuelCalculator.lastSegmentStats(fuel);

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[{ paddingTop: 12, paddingBottom: TAB_BAR_BOTTOM_OFFSET + 96 }, contentStyle]}>
        <FadeInUp index={0}><View style={styles.photoWrap}>
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.photo} />
          ) : (
            <View style={[styles.photo, styles.photoPlaceholder]}>
              <Ionicons name="car-sport" size={56} color={theme.text} />
            </View>
          )}
        </View></FadeInUp>

        <FadeInUp index={1}><View style={styles.heroCard}>
          <PressableScale
            onPress={() => navigation.navigate('CarDetails', { financingId, readOnly, ownerUsername })}
            accessibilityLabel="Informações gerais do carro"
          >
            <View style={styles.heroHead}>
              <Text style={styles.heroName} numberOfLines={1}>
                {[car.carName, car.year].filter(Boolean).join(' ')}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
            </View>
          </PressableScale>
          {[car.brand, car.model].filter(Boolean).length > 0 && (
            <Text style={styles.heroSub}>{[car.brand, car.model].filter(Boolean).join(' ')}</Text>
          )}
          <View style={styles.heroSep} />
          <Text style={styles.kmLabel}>Quilometragem atual</Text>
          <View style={styles.kmRow}>
            <CountUpText style={styles.kmValue} value={car.currentKm} format={n => `${Math.round(n).toLocaleString('pt-BR')} km`} />
            {!readOnly && (
              <PressableScale onPress={() => setShowKmSheet(true)}>
                <Text style={styles.updateKm}>Atualizar km</Text>
              </PressableScale>
            )}
          </View>
          <View style={styles.heroSep} />
          <Text style={styles.kmLabel}>Média de consumo</Text>
          <View style={styles.kmRow}>
            {lastConsumption != null ? (
              <CountUpText
                style={styles.kmValue}
                value={lastConsumption.kmL}
                format={n => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km/L`}
              />
            ) : (
              <Text style={styles.kmValue}>— km/L</Text>
            )}
            {lastConsumption != null && lastConsumption.costPerKm > 0 ? (
              <Text style={styles.consumptionCost}>{formatBRL(lastConsumption.costPerKm)}/km</Text>
            ) : lastConsumption == null ? (
              <Text style={styles.consumptionHint}>Sem média ainda</Text>
            ) : null}
          </View>
        </View></FadeInUp>

        <FadeInUp index={2}><Text style={styles.roadTitle}>Sua estrada</Text></FadeInUp>
        <FadeInUp index={3}><View style={styles.roadWrap}>
          <RoadRail />
          <View style={{ flex: 1, gap: 10 }}>
            {(() => {
              const events = [
                ...fuel.slice(0, 4).map(f => ({
                  key: `fuel-${f.id}`,
                  date: f.date ?? f.createdAt,
                  icon: 'water-outline' as const,
                  title: `Abastecimento${f.fuelType ? ` · ${f.fuelType}` : ''}`,
                  meta: [
                    f.date != null ? formatDate(f.date) : null,
                    f.km != null ? `${f.km.toLocaleString('pt-BR')} km` : null,
                    formatBRL(f.totalValue),
                    f.liters != null ? `${f.liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L` : null,
                  ].filter(Boolean).join(' · '),
                  badge: f.fullTank ? 'Tanque cheio' : null,
                })),
                ...maintenances.filter(m => m.status === 'done').slice(0, 3).map(m => ({
                  key: `maint-${m.id}`,
                  date: m.serviceDate ?? m.createdAt,
                  icon: 'construct-outline' as const,
                  title: m.description,
                  meta: [
                    m.serviceDate != null ? formatDate(m.serviceDate) : null,
                    m.kmAtService != null ? `${m.kmAtService.toLocaleString('pt-BR')} km` : null,
                    formatBRL(m.totalValue),
                  ].filter(Boolean).join(' · '),
                  badge: null as string | null,
                })),
                ...maintenances.filter(m => m.status === 'pending').slice(0, 2).map(m => ({
                  key: `pend-${m.id}`,
                  date: m.dueDate ?? m.createdAt,
                  icon: 'alert-circle-outline' as const,
                  title: m.description,
                  meta: [
                    m.dueKm != null ? `até ${m.dueKm.toLocaleString('pt-BR')} km` : null,
                    m.dueDate != null ? formatDate(m.dueDate) : null,
                  ].filter(Boolean).join(' · ') || 'Sem previsão',
                  badge: 'Pendente' as string | null,
                })),
              ].sort((a, b) => b.date - a.date).slice(0, 6);
              if (events.length === 0) {
                return (
                  <FadeInUp index={0}><View style={styles.roadCard}>
                    <Text style={styles.roadCardTitle}>Sua jornada começa aqui</Text>
                    <Text style={styles.roadCardMeta}>Registre o primeiro cuidado com seu carro.</Text>
                  </View></FadeInUp>
                );
              }
              return events.map((ev, evIndex) => (
                <FadeInUp key={ev.key} index={evIndex}><View style={styles.roadCard}>
                  <View style={styles.roadCardHead}>
                    <Ionicons name={ev.icon} size={16} color={theme.textSecondary} />
                    <Text style={styles.roadCardTitle} numberOfLines={1}>{ev.title}</Text>
                    {ev.badge ? <StatusPill label={ev.badge} tone={ev.badge === 'Pendente' ? 'warning' : 'success'} /> : null}
                  </View>
                  <Text style={styles.roadCardMeta}>{ev.meta}</Text>
                </View></FadeInUp>
              ));
            })()}
          </View>
        </View></FadeInUp>
      </ScrollView>

      <FabPlus gasStation bottom={TAB_BAR_BOTTOM_OFFSET + 16} onPress={() => navigation.navigate('Fuel', { financingId, readOnly, currentKm: car.currentKm })} />
      <UpdateKmSheet
        visible={showKmSheet}
        financingId={financingId}
        currentKm={car.currentKm}
        onClose={() => setShowKmSheet(false)}
        onSaved={() => { setShowKmSheet(false); reload().catch(() => null); }}
      />
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  heroCard: { marginHorizontal: 16, marginBottom: 18, backgroundColor: theme.card, borderRadius: 24, padding: 18, gap: 4 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroName: { flex: 1, fontSize: 19, fontWeight: '800', color: theme.text },
  heroSub: { fontSize: 14, color: theme.textSecondary },
  heroSep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 10 },
  kmLabel: { fontSize: 14, color: theme.textSecondary },
  kmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  kmValue: { fontSize: 36, fontWeight: '800', letterSpacing: -0.6, color: theme.text },
  updateKm: { fontSize: 15, fontWeight: '700', color: theme.text, paddingVertical: 8 },
  consumptionCost: { fontSize: 15, fontWeight: '700', color: theme.textSecondary },
  consumptionHint: { fontSize: 14, color: theme.textSecondary },
  roadTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4, color: theme.text, marginHorizontal: 16, marginBottom: 12 },
  roadWrap: { flexDirection: 'row', gap: 12, marginHorizontal: 16, marginBottom: 18 },
  roadCard: { backgroundColor: theme.card, borderRadius: 24, padding: 14, gap: 4 },
  roadCardHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  roadCardTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: theme.text },
  roadCardMeta: { fontSize: 13, color: theme.textSecondary, lineHeight: 18 },
  photoWrap: { marginHorizontal: 16, marginBottom: 12, borderRadius: 24, overflow: 'hidden' },
  photo: { width: '100%', height: 200 },
  photoPlaceholder: { backgroundColor: theme.cardElevated, alignItems: 'center', justifyContent: 'center' },
});
