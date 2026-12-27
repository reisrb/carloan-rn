import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, Text, TextStyle, View, ViewStyle,
} from 'react-native';
import { useTheme } from '../theme';

/**
 * Shared motion primitives for the whole app.
 *
 * Performance rules (the PWA stuttered before, so these are strict):
 * - transform/opacity only, native driver, never layout/height/blur;
 * - short iOS-like durations (200-400ms) with the sheet easing curve;
 * - list stagger is capped to the first items, long lists stay still;
 * - everything collapses to instant when the user prefers reduced motion.
 */

export const IOS_EASING = Easing.bezier(0.32, 0.72, 0, 1);

const webWillChange = Platform.OS === 'web'
  ? ({ willChange: 'transform, opacity', backfaceVisibility: 'hidden' } as any)
  : null;

let reducedMotionCache: boolean | null = null;
const reducedMotionListeners = new Set<(v: boolean) => void>();

function readReducedMotion(): boolean {
  if (reducedMotionCache != null) return reducedMotionCache;
  if (Platform.OS === 'web') {
    try {
      reducedMotionCache = !!(globalThis as any).matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    } catch { reducedMotionCache = false; }
  } else {
    reducedMotionCache = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(v => {
        reducedMotionCache = v;
        reducedMotionListeners.forEach(fn => fn(v));
      })
      .catch(() => null);
  }
  return reducedMotionCache;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReducedMotion);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const mq = (globalThis as any).matchMedia?.('(prefers-reduced-motion: reduce)');
      if (!mq) return;
      const onChange = (e: any) => { reducedMotionCache = !!e.matches; setReduced(!!e.matches); };
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    }
    reducedMotionListeners.add(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', v => {
      reducedMotionCache = v;
      setReduced(v);
    });
    return () => { reducedMotionListeners.delete(setReduced); sub.remove(); };
  }, []);
  return reduced;
}

/** Fade + gentle rise on mount. `index` staggers list items (capped). */
export const FadeInUp: React.FC<{
  index?: number;
  delay?: number;
  distance?: number;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
}> = ({ index = 0, delay, distance = 14, style, children }) => {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { progress.setValue(1); return; }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 340,
      delay: delay ?? (index <= 8 ? index * 45 : 0),
      easing: IOS_EASING,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // Mount-only entrance; index/delay are read once on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  return (
    <Animated.View style={[style as any, webWillChange, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
};

/**
 * Short count-up for hero numbers. Animates from the previous value
 * (from 0 on first mount), ~650ms ease-out, and only re-renders while
 * the formatted text actually changes.
 */
export const CountUpText: React.FC<{
  value: number;
  format: (n: number) => string;
  style?: TextStyle | TextStyle[];
  duration?: number;
}> = ({ value, format, style, duration = 650 }) => {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(() => format(reduced ? value : 0));
  const fromRef = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const from = fromRef.current;
    if (reduced || from === value) {
      fromRef.current = value;
      setDisplay(formatRef.current(value));
      return;
    }
    let raf = 0;
    let lastText = '';
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (value - from) * eased;
      const text = formatRef.current(t === 1 ? value : current);
      if (text !== lastText) { lastText = text; setDisplay(text); }
      if (t < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); fromRef.current = value; };
  }, [value, reduced, duration]);

  return <Text style={style as any}>{display}</Text>;
};

/** Pulsing placeholder block (opacity only). */
export const Skeleton: React.FC<{ style?: ViewStyle | ViewStyle[] }> = ({ style }) => {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    if (reduced) { opacity.setValue(0.45); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.75, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.35, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, opacity]);
  return <Animated.View style={[style as any, { backgroundColor: theme.cardElevated, opacity }]} />;
};

/** Full-screen loading skeleton: title bar + a few cards. */
export const SkeletonScreen: React.FC<{ cards?: number }> = ({ cards = 3 }) => {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.bg, paddingHorizontal: 16, paddingTop: 24, gap: 14 }}>
      <Skeleton style={{ width: '55%', height: 34, borderRadius: 12 }} />
      <Skeleton style={{ width: '35%', height: 16, borderRadius: 8 }} />
      {Array.from({ length: cards }).map((_, i) => (
        <Skeleton key={i} style={{ height: i === 0 ? 150 : 96, borderRadius: 24 }} />
      ))}
    </View>
  );
};

/** Chart bar growing from the bottom via scaleY (no layout animation). */
export const AnimatedBar: React.FC<{
  index?: number;
  style?: ViewStyle | ViewStyle[];
}> = ({ index = 0, style }) => {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { progress.setValue(1); return; }
    const anim = Animated.timing(progress, {
      toValue: 1, duration: 450, delay: Math.min(index, 10) * 40,
      easing: IOS_EASING, useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, progress]);
  return (
    <Animated.View
      style={[style as any, { transformOrigin: 'bottom' } as any, { transform: [{ scaleY: progress }] }]}
    />
  );
};

/** Horizontal progress fill via scaleX from the left (no width animation). */
export const AnimatedProgress: React.FC<{
  progress: number;
  style?: ViewStyle | ViewStyle[];
}> = ({ progress, style }) => {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(reduced ? progress : 0)).current;
  useEffect(() => {
    if (reduced) { value.setValue(progress); return; }
    const anim = Animated.timing(value, {
      toValue: progress, duration: 550, easing: IOS_EASING, useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, reduced, value]);
  return (
    <Animated.View
      style={[style as any, { width: '100%', transformOrigin: 'left' } as any, { transform: [{ scaleX: value }] }]}
    />
  );
};

/**
 * iOS segmented control with a sliding pill. The pill moves with a
 * spring on translateX only; labels crossfade by color swap.
 */
export const AnimatedSegment: React.FC<{
  options: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  trackColor: string;
  activeColor: string;
  textColor: string;
  activeTextColor: string;
}> = ({ options, selectedIndex, onSelect, trackColor, activeColor, textColor, activeTextColor }) => {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const position = useRef(new Animated.Value(selectedIndex)).current;
  const firstLayout = useRef(true);

  useEffect(() => {
    if (reduced || firstLayout.current) { position.setValue(selectedIndex); return; }
    const anim = Animated.spring(position, {
      toValue: selectedIndex, useNativeDriver: true, speed: 22, bounciness: 4,
    });
    anim.start();
    return () => anim.stop();
  }, [selectedIndex, reduced, position]);

  const pillWidth = width > 0 ? (width - 6) / options.length : 0;
  const translateX = position.interpolate({
    inputRange: options.map((_, i) => i),
    outputRange: options.map((_, i) => i * pillWidth),
  });

  return (
    <View
      style={[stylesSegment.track, { backgroundColor: trackColor }]}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
        if (firstLayout.current) {
          firstLayout.current = false;
          position.setValue(selectedIndex);
        }
      }}
    >
      {width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            stylesSegment.pill,
            webWillChange,
            { width: pillWidth, backgroundColor: activeColor, transform: [{ translateX }] },
          ]}
        />
      )}
      {options.map((label, i) => (
        <Pressable
          key={label}
          style={stylesSegment.btn}
          onPress={() => onSelect(i)}
          accessibilityRole="button"
          accessibilityState={{ selected: i === selectedIndex }}
        >
          <Text style={[stylesSegment.text, { color: i === selectedIndex ? activeTextColor : textColor }]}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
};

const stylesSegment = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: 3, position: 'relative' },
  pill: { position: 'absolute', top: 3, bottom: 3, left: 3, borderRadius: 999 },
  btn: { flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center', zIndex: 1 },
  text: { fontSize: 14, fontWeight: '700' },
});
