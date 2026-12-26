import React, { useMemo, useRef } from 'react';
import {
  Animated, Platform, Pressable, StyleSheet, Text, Vibration, View, ViewStyle,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';

/** Light iOS-like haptic tap without adding a native dependency. */
export function haptic() {
  try {
    if (Platform.OS === 'web') {
      (globalThis as any).navigator?.vibrate?.(8);
    } else {
      Vibration.vibrate(8);
    }
  } catch { /* haptics are best-effort */ }
}

const webBlur = Platform.OS === 'web'
  ? ({ backdropFilter: 'blur(20px) saturate(180%)', WebkitBackdropFilter: 'blur(20px) saturate(180%)' } as any)
  : null;

export const materialStyle = webBlur;

/** Pressable with a springy iOS scale micro-interaction. */
export const PressableScale: React.FC<{
  onPress?: () => void;
  disabled?: boolean;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
  accessibilityLabel?: string;
}> = ({ onPress, disabled, style, children, accessibilityLabel }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const spring = (to: number) => Animated.spring(scale, {
    toValue: to, useNativeDriver: true, speed: 40, bounciness: 6,
  }).start();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => { haptic(); onPress?.(); }}
      onPressIn={() => spring(0.965)}
      onPressOut={() => spring(1)}
    >
      <Animated.View style={[style as any, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
};

/** Floating white/black circular button, as in the reference.
 *  `gasStation` swaps the + for the fuel-pump icon used before the restyle. */
export const FabPlus: React.FC<{
  onPress: () => void;
  bottom: number;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  gasStation?: boolean;
}> = ({ onPress, bottom, icon = 'add', gasStation }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={[styles.fabWrap, { bottom }]}>
      <PressableScale onPress={onPress} style={styles.fab} accessibilityLabel={gasStation ? 'Abastecimentos' : 'Adicionar'}>
        {gasStation
          ? <MaterialCommunityIcons name="gas-station" size={27} color={theme.onPrimary} />
          : <Ionicons name={icon} size={30} color={theme.onPrimary} />}
      </PressableScale>
    </View>
  );
};

/** Translucent pill of actions for the top-right corner. */
export const TopPill: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return <View style={[styles.topPill, materialStyle]}>{children}</View>;
};

export const TopPillButton: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  label: string;
}> = ({ icon, onPress, label }) => {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} style={{ paddingHorizontal: 14, paddingVertical: 9 }}>
      <Ionicons name={icon} size={22} color={theme.text} />
    </PressableScale>
  );
};

export type PillTone = 'danger' | 'warning' | 'success' | 'neutral';

/** Outlined status pill: Vencida / Em breve / Em dia / Sem registro. */
export const StatusPill: React.FC<{ label: string; tone?: PillTone; icon?: React.ComponentProps<typeof Ionicons>['name'] }> = ({ label, tone = 'neutral', icon }) => {
  const theme = useTheme();
  const color = tone === 'danger' ? theme.danger
    : tone === 'warning' ? theme.warning
    : tone === 'success' ? theme.success
    : theme.textSecondary;
  return (
    <View style={[stylesPill.pill, { borderColor: color }]}>
      {icon ? <Ionicons name={icon} size={11} color={color} /> : null}
      <Text style={[stylesPill.text, { color }]} numberOfLines={1}>{label}</Text>
    </View>
  );
};

const stylesPill = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderWidth: 1.2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  text: { fontSize: 12, fontWeight: '700' },
});

/** Vertical "road" rail with dashed lane markings and a top-down car. */
export const RoadRail: React.FC<{ height?: number }> = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={styles.road} pointerEvents="none">
      <View style={styles.roadEdge} />
      <View style={styles.lane}>
        {Array.from({ length: 14 }).map((_, i) => <View key={i} style={styles.dash} />)}
      </View>
      <View style={styles.roadEdge} />
      <View style={styles.carTop}>
        <Ionicons name="car-sport" size={20} color={theme.text} />
      </View>
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  fabWrap: { position: 'absolute', right: 20, zIndex: 20 },
  fab: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: theme.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  topPill: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 999,
    backgroundColor: theme.material, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border,
    overflow: 'hidden',
  },
  road: {
    width: 44, alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between',
    backgroundColor: '#2C2C2E', borderRadius: 16, overflow: 'hidden',
    paddingVertical: 6,
  },
  roadEdge: { width: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  lane: { alignItems: 'center', gap: 14, paddingTop: 46 },
  dash: { width: 3, height: 18, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.55)' },
  carTop: {
    position: 'absolute', top: 10, alignSelf: 'center', left: 7,
    width: 30, height: 30, borderRadius: 15, backgroundColor: theme.card,
    alignItems: 'center', justifyContent: 'center',
  },
});
