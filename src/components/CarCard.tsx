import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { Financing, hasFinancing } from '../types';
import { imageService } from '../services/imageService';
import { PressableScale, StatusPill } from './ui';
import { AnimatedProgress, CountUpText } from './animations';

interface Props {
  car: Financing;
  paidCount: number;
  onPress: () => void;
  ownerUsername?: string;
}

export const CarCard: React.FC<Props> = ({ car, paidCount, onPress, ownerUsername }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (car.carPhotoPath) {
      imageService.getOrCachePhoto(car.carPhotoPath).then(url => { if (active) setPhotoUrl(url); });
    } else {
      setPhotoUrl(null);
    }
    return () => { active = false; };
  }, [car.carPhotoPath]);

  const financed = hasFinancing(car);
  const progress = financed ? paidCount / car.totalInstallments : 0;
  const subtitle = [car.brand, car.model].filter(Boolean).join(' ') || (financed ? car.bank : null);

  const displayName = [car.carName, car.year].filter(Boolean).join(' ');
  return (
    <PressableScale onPress={onPress} style={styles.card}>
      <View style={styles.headRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
          {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.photoPlaceholder]}>
            <Ionicons name="car-sport" size={24} color={theme.textSecondary} />
          </View>
        )}
        <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
      </View>
      <View style={styles.sep} />
      <Text style={styles.kmLabel}>Quilometragem atual</Text>
      <View style={styles.kmRow}>
        <CountUpText style={styles.kmValue} value={car.currentKm} format={n => `${Math.round(n).toLocaleString('pt-BR')} km`} />
        {ownerUsername ? (
          <StatusPill label={`@${ownerUsername}`} tone="neutral" icon="person" />
        ) : financed ? (
          <StatusPill label={`${paidCount}/${car.totalInstallments} parcelas`} tone="neutral" />
        ) : null}
      </View>
      {financed && (
        <View style={styles.progressBar}>
          <AnimatedProgress progress={Math.min(1, progress)} style={styles.progressFill} />
        </View>
      )}
    </PressableScale>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  card: {
    backgroundColor: theme.card, borderRadius: 24, padding: 18,
    marginHorizontal: 16, marginBottom: 12, gap: 8,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 52, height: 52, borderRadius: 24 },
  photoPlaceholder: { backgroundColor: theme.cardElevated, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 19, fontWeight: '800', color: theme.text },
  subtitle: { fontSize: 14, color: theme.textSecondary },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 4 },
  kmLabel: { fontSize: 14, color: theme.textSecondary },
  kmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  kmValue: { fontSize: 34, fontWeight: '800', letterSpacing: -0.5, color: theme.text },
  progressBar: { height: 6, borderRadius: 3, backgroundColor: theme.separator, overflow: 'hidden', marginTop: 4 },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: theme.primary },
});
