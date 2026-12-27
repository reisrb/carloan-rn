import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { FadeInUp } from '../components/animations';
import { useResponsive } from '../hooks/useResponsive';
import { TAB_BAR_BOTTOM_OFFSET } from '../navigation';

/**
 * One visual identity — monochrome, fluid iOS-like — following the
 * phone's appearance (dark phone, dark app; light phone, light app).
 * Accent-color and background pickers were removed: they mixed the
 * old look into every screen.
 */
export const AppearanceScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();

  return (
    <ScrollView style={styles.container} contentContainerStyle={[{ paddingBottom: TAB_BAR_BOTTOM_OFFSET + 20 }, contentStyle]}>
      <FadeInUp index={0}><Text style={styles.largeTitle}>Visual</Text></FadeInUp>
      <FadeInUp index={1}><View style={styles.card}>
        <View style={styles.iconCircle}>
          <Ionicons name={theme.dark ? 'moon' : 'sunny'} size={22} color={theme.onPrimary} />
        </View>
        <Text style={styles.cardTitle}>Segue o tema do celular</Text>
        <Text style={styles.cardText}>
          O CarLoan acompanha a aparência do aparelho: no tema escuro, fundo preto e cards
          cinza-escuros; no claro, fundo cinza-claro e cards brancos — sempre monocromático,
          com animações fluidas estilo iOS. Não há cor de destaque nem fundo personalizável.
        </Text>
        <View style={styles.previewBtn}>
          <Text style={styles.previewBtnText}>Botão primário</Text>
        </View>
      </View></FadeInUp>
    </ScrollView>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  largeTitle: {
    fontSize: 34, fontWeight: '800', letterSpacing: -0.6, color: theme.text,
    marginHorizontal: 20, marginTop: 12, marginBottom: 16,
  },
  card: { marginHorizontal: 16, backgroundColor: theme.card, borderRadius: 24, padding: 20, gap: 10 },
  iconCircle: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: theme.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  cardTitle: { fontSize: 19, fontWeight: '800', color: theme.text },
  cardText: { fontSize: 14, lineHeight: 20, color: theme.textSecondary },
  previewBtn: {
    alignSelf: 'flex-start', backgroundColor: theme.primary, borderRadius: 999,
    paddingHorizontal: 20, paddingVertical: 12, marginTop: 4,
  },
  previewBtnText: { fontSize: 15, fontWeight: '800', color: theme.onPrimary },
});
