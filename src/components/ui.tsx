import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, Vibration, View, ViewStyle,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { useReducedMotion } from './animations';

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
  ? ({ backdropFilter: 'blur(14px) saturate(160%)', WebkitBackdropFilter: 'blur(14px) saturate(160%)' } as any)
  : null;

export const materialStyle = webBlur;


const SHEET_EASING = Easing.bezier(0.32, 0.72, 0, 1); // iOS sheet curve
const sheetWebStyle = Platform.OS === 'web'
  ? ({ willChange: 'transform', backfaceVisibility: 'hidden' } as any)
  : null;

/**
 * Shared bottom-up sheet/modal for every create/edit form.
 *
 * Why not Modal animationType="slide": on the PWA (react-native-web +
 * Safari) that animates a percentage translateY over a full-screen
 * subtree, which repaints instead of compositing and stutters while
 * rising. Here the entrance is a pixel translateY + backdrop opacity
 * only (transform/opacity, native driver), no layout/height animation
 * and no blur recalculating behind the sheet. The form mounts first
 * and the motion starts two frames later, so prefill renders settle
 * before anything moves instead of janking mid-rise.
 *
 * variant "page": full-screen sheet (the cadastro forms).
 * variant "bottom": card anchored to the bottom, tap backdrop to close.
 * Closing animates back down before unmounting.
 */
export const SheetModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  variant?: 'page' | 'bottom';
  children: React.ReactNode;
}> = ({ visible, onClose, variant = 'page', children }) => {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (visible) { setMounted(true); return; }
    if (!mounted) return;
    animRef.current?.stop();
    const anim = Animated.timing(progress, {
      toValue: 0, duration: 280, easing: SHEET_EASING, useNativeDriver: true,
    });
    animRef.current = anim;
    anim.start(({ finished }) => { if (finished) setMounted(false); });
  }, [visible, mounted, progress]);

  useEffect(() => {
    if (!mounted || !visible) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        animRef.current?.stop();
        const anim = Animated.timing(progress, {
          toValue: 1, duration: 380, easing: SHEET_EASING, useNativeDriver: true,
        });
        animRef.current = anim;
        anim.start();
      });
    });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [mounted, visible, progress]);

  if (!mounted) return null;
  const travel = variant === 'page' ? height : Math.min(440, height);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });
  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1], outputRange: [0, variant === 'page' ? 0.35 : 0.45],
  });
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={stylesSheet.root}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, stylesSheet.backdrop, { opacity: backdropOpacity }]}
        />
        {variant === 'bottom' && (
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        )}
        <Animated.View
          pointerEvents={variant === 'bottom' ? 'box-none' : 'auto'}
          style={[
            variant === 'page' ? StyleSheet.absoluteFill : stylesSheet.bottomWrap,
            sheetWebStyle,
            { transform: [{ translateY }] },
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
};

const stylesSheet = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: '#000000' },
  bottomWrap: { flex: 1, justifyContent: 'flex-end', padding: 12 },
});

/** Pressable with a springy iOS scale micro-interaction. */
export const PressableScale: React.FC<{
  onPress?: () => void;
  disabled?: boolean;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
  accessibilityLabel?: string;
}> = ({ onPress, disabled, style, children, accessibilityLabel }) => {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const spring = (to: number) => {
    animRef.current?.stop();
    const anim = Animated.spring(scale, {
      toValue: reduced && to !== 1 ? 0.99 : to, useNativeDriver: true, speed: 40, bounciness: 6,
    });
    animRef.current = anim;
    anim.start();
  };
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
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { pop.setValue(1); return; }
    const anim = Animated.spring(pop, {
      toValue: 1, delay: 180, useNativeDriver: true, speed: 16, bounciness: 9,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, pop]);
  const fabScale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return (
    <Animated.View style={[styles.fabWrap, { bottom, opacity: pop, transform: [{ scale: fabScale }] }]}>
      <PressableScale onPress={onPress} style={styles.fab} accessibilityLabel={gasStation ? 'Abastecimentos' : 'Adicionar'}>
        {gasStation
          ? <MaterialCommunityIcons name="gas-station" size={27} color={theme.onPrimary} />
          : <Ionicons name={icon} size={30} color={theme.onPrimary} />}
      </PressableScale>
    </Animated.View>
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
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { pop.setValue(1); return; }
    const anim = Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 8 });
    anim.start();
    return () => anim.stop();
  }, [reduced, pop]);
  const pillScale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
  const color = tone === 'danger' ? theme.danger
    : tone === 'warning' ? theme.warning
    : tone === 'success' ? theme.success
    : theme.textSecondary;
  return (
    <Animated.View style={[stylesPill.pill, { borderColor: color, opacity: pop, transform: [{ scale: pillScale }] }]}>
      {icon ? <Ionicons name={icon} size={11} color={color} /> : null}
      <Text style={[stylesPill.text, { color }]} numberOfLines={1}>{label}</Text>
    </Animated.View>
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

const DASH_HEIGHT = 18;
const DASH_GAP = 14;
const LANE_TOP = 46; // room for the car at the top
const ROAD_PADDING = 6;
/** Cap the rendered dashes; beyond this the spacing grows instead of the view count. */
const MAX_DASHES = 400;

/**
 * Vertical "road" rail with dashed lane markings and a top-down car.
 * The rail stretches to the full height of the list beside it, and the
 * dashes are generated from that measured height, so the lane markings
 * run from the top to the last item however long the list gets.
 */
export const RoadRail: React.FC<{ height?: number }> = React.memo(({ height: heightProp }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const reduced = useReducedMotion();
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) { bob.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, bob]);
  const carShift = bob.interpolate({ inputRange: [0, 1], outputRange: [0, 3] });
  const height = heightProp ?? measuredHeight;
  const usable = Math.max(0, height - ROAD_PADDING * 2 - LANE_TOP);
  const step = Math.max(DASH_HEIGHT + DASH_GAP, usable / MAX_DASHES);
  const dashCount = usable > 0 ? Math.floor(usable / step) + 1 : 0;
  return (
    <View
      style={styles.road}
      pointerEvents="none"
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (Math.abs(h - measuredHeight) > 1) setMeasuredHeight(h);
      }}
    >
      <View style={styles.roadEdge} />
      <View style={[styles.lane, { gap: step - DASH_HEIGHT }]}>
        {Array.from({ length: dashCount }).map((_, i) => <View key={i} style={styles.dash} />)}
      </View>
      <View style={styles.roadEdge} />
      <Animated.View style={[styles.carTop, { transform: [{ translateY: carShift }] }]}>
        <Ionicons name="car-sport" size={20} color={theme.text} />
      </Animated.View>
    </View>
  );
});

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
    paddingVertical: ROAD_PADDING,
  },
  roadEdge: { width: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  lane: { alignItems: 'center', paddingTop: LANE_TOP },
  dash: { width: 3, height: DASH_HEIGHT, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.55)' },
  carTop: {
    position: 'absolute', top: 10, alignSelf: 'center', left: 7,
    width: 30, height: 30, borderRadius: 15, backgroundColor: theme.card,
    alignItems: 'center', justifyContent: 'center',
  },
});
