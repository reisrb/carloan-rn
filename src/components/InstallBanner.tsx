import React, { useEffect, useState } from 'react';
import { Platform, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { materialStyle } from './ui';

const DISMISSED_KEY = 'pwa_banner_dismissed';

function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua);
  const isStandalone = (window.navigator as any).standalone === true;
  return isIOS && !isStandalone;
}

export function InstallBanner() {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isIOSSafari()) return;
    if (localStorage.getItem(DISMISSED_KEY)) return;
    setVisible(true);
  }, []);

  if (!visible) return null;

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, '1');
    setVisible(false);
  }

  return (
    <View style={[styles.container, materialStyle, { backgroundColor: theme.material, borderColor: theme.border }]}>
      <View style={styles.row}>
        <Text style={[styles.text, { color: theme.text }]}>
          Instale o app: toque em{' '}
          <Ionicons name="share-outline" size={16} color={theme.text} />
          {' '}e depois{' '}
          <Text style={{ fontWeight: '600' }}>"Adicionar à Tela de Início"</Text>
        </Text>
        <TouchableOpacity activeOpacity={0.75} onPress={dismiss} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="close" size={18} color={theme.textSecondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute' as any,
    bottom: 108,
    left: 16,
    right: 16,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    zIndex: 9999,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  text: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
});
