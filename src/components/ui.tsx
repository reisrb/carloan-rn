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
const SHEET_ENTER_MS = 320;
const SHEET_EXIT_MS = 260;

/**
 * While any sheet is mounted, backdrop blur behind it is switched off
 * (tab bar / top pill / header buttons use backdrop-filter, and Safari
 * recomputes that blur on every frame the sheet moves over it — the
 * main cause of the stuttery rise on the iPhone PWA). The sheet covers
 * those surfaces and the backdrop dims them, so the final look is
 * unchanged; blur returns as soon as the sheet unmounts. The road
 * car's idle bob loop also pauses so no JS animation competes with
 * the rise.
 */
let openSheetCount = 0;
const sheetOpenListeners = new Set<(open: boolean) => void>();
function setSheetOpen(delta: number) {
  openSheetCount = Math.max(0, openSheetCount + delta);
  const open = openSheetCount > 0;
  sheetOpenListeners.forEach(fn => fn(open));
  if (Platform.OS !== 'web') return;
  try {
    const doc = (globalThis as any).document;
    if (!doc) return;
    if (!doc.getElementById('carloan-sheet-perf')) {
      const style = doc.createElement('style');
      style.id = 'carloan-sheet-perf';
      style.textContent =
        'html.carloan-sheet-open *{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}';
      doc.head.appendChild(style);
    }
    doc.documentElement.classList.toggle('carloan-sheet-open', open);
  } catch { /* best-effort */ }
}
function useAnySheetOpen(): boolean {
  const [open, setOpen] = useState(openSheetCount > 0);
  useEffect(() => {
    sheetOpenListeners.add(setOpen);
    return () => { sheetOpenListeners.delete(setOpen); };
  }, []);
  return open;
}

/**
 * Shared bottom-up sheet/modal for every create/edit form.
 *
 * On the web/PWA the rise is a CSS transition on transform/opacity:
 * react-native-web's Animated is JS-driven (useNativeDriver is a no-op
 * there), so every frame cost a JS tick + style recalc over the whole
 * form subtree and Safari dropped frames. A CSS transition runs on
 * the compositor instead. The form mounts off-screen, prefill effects
 * settle in that first paint, and a single rAF later the transition
 * starts — no two-frame dead time, no mounting mid-rise. will-change
 * is dropped once the sheet settles so the layer does not linger.
 * Native keeps the Animated timing path.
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
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  // Web phase machine: 'enter' (off-screen) -> 'open' -> 'exit' -> unmount.
  const [phase, setPhase] = useState<'enter' | 'open' | 'exit'>(visible ? 'enter' : 'exit');
  const [settled, setSettled] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    if (!mounted) return;
    setSheetOpen(1);
    return () => setSheetOpen(-1);
  }, [mounted]);

  useEffect(() => {
    if (visible) {
      setSettled(false);
      setPhase('enter');
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (isWeb) { setPhase('exit'); return; }
    animRef.current?.stop();
    const anim = Animated.timing(progress, {
      toValue: 0, duration: reduced ? 0 : SHEET_EXIT_MS, easing: SHEET_EASING, useNativeDriver: true,
    });
    animRef.current = anim;
    anim.start(({ finished }) => { if (finished) setMounted(false); });
  }, [visible, mounted, progress, isWeb, reduced]);

  useEffect(() => {
    if (!mounted || !visible) return;
    if (isWeb) {
      const raf = requestAnimationFrame(() => setPhase('open'));
      const done = setTimeout(() => setSettled(true), SHEET_ENTER_MS + 60);
      return () => { cancelAnimationFrame(raf); clearTimeout(done); };
    }
    animRef.current?.stop();
    const anim = Animated.timing(progress, {
      toValue: 1, duration: reduced ? 0 : SHEET_ENTER_MS, easing: SHEET_EASING, useNativeDriver: true,
    });
    animRef.current = anim;
    anim.start();
    return () => anim.stop();
  }, [mounted, visible, progress, isWeb, reduced]);

  useEffect(() => {
    if (!isWeb || phase !== 'exit' || visible || !mounted) return;
    const t = setTimeout(() => setMounted(false), reduced ? 0 : SHEET_EXIT_MS + 30);
    return () => clearTimeout(t);
  }, [isWeb, phase, visible, mounted, reduced]);

  if (!mounted) return null;
  const travel = variant === 'page' ? height : Math.min(440, height);
  const backdropTarget = variant === 'page' ? 0.35 : 0.45;

  if (isWeb) {
    const open = phase === 'open';
    const duration = reduced ? 0 : phase === 'exit' ? SHEET_EXIT_MS : SHEET_ENTER_MS;
    const transition = `transform ${duration}ms cubic-bezier(0.32,0.72,0,1)`;
    return (
      <Modal visible transparent animationType="none" onRequestClose={onClose}>
        <View style={stylesSheet.root}>
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, stylesSheet.backdrop, {
              opacity: open ? backdropTarget : 0,
              transition: `opacity ${duration}ms cubic-bezier(0.32,0.72,0,1)`,
            } as any]}
          />
          {variant === 'bottom' && (
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
          )}
          <View
            pointerEvents={variant === 'bottom' ? 'box-none' : 'auto'}
            style={[
              variant === 'page' ? StyleSheet.absoluteFill : stylesSheet.bottomWrap,
              {
                transform: `translate3d(0, ${open ? 0 : travel}px, 0)`,
                transition,
                willChange: settled && open ? 'auto' : 'transform',
                backfaceVisibility: 'hidden',
              } as any,
            ]}
          >
            {children}
          </View>
        </View>
      </Modal>
    );
  }

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });
  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1], outputRange: [0, backdropTarget],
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
    flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0,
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
  const sheetOpen = useAnySheetOpen();
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || sheetOpen) { bob.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, sheetOpen, bob]);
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
