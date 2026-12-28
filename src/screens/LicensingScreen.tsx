import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Licensing, licensingStatus } from '../types';
import { licensingService, isLicensingTableMissing } from '../services/licensingService';
import { financingService } from '../services/financingService';
import { plateFinal } from '../utils/ipvaCalendar';
import { daysUntil, formatDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { LicensingSheet } from '../components/LicensingSheet';
import { FadeInUp, SkeletonScreen } from '../components/animations';
import { FabPlus, PressableScale, StatusPill } from '../components/ui';
import { RootStackParamList, TAB_BAR_BOTTOM_OFFSET } from '../navigation';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'Licensing'>;

/**
 * Licenciamento of one car, year by year, mirroring the IPVA area:
 * tap the circle to mark paid or undo in one touch, tap the row to
 * edit value/due/paid date. The due date comes from the car's
 * plate final (SP calendar) — never typed in the form.
 */
export const LicensingScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { financingId, readOnly, startCreate, createYear, createAmount, createEstimated } = route.params;

  const [items, setItems] = useState<Licensing[]>([]);
  const [carPlate, setCarPlate] = useState('');
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [sheet, setSheet] = useState<{
    existing: Licensing | null;
    prefill?: { year: number; cents: number; estimated: boolean };
  } | null>(null);
  const autoOpened = useRef(false);

  const load = useCallback(async () => {
    try {
      const [list, car] = await Promise.all([
        licensingService.listByCar(financingId),
        financingService.getById(financingId).catch(() => null),
      ]);
      setItems(list);
      setCarPlate(car?.licensePlate ?? '');
      setTableMissing(false);
      // Auto-open the create form only for a year with NOTHING
      // registered — a registered year is never estimated over.
      const createYearFree = createYear == null
        ? list.length === 0
        : !list.some(i => i.year === createYear);
      if (startCreate && !autoOpened.current && createYearFree && !readOnly) {
        autoOpened.current = true;
        setSheet({
          existing: null,
          prefill: createYear != null
            ? {
                year: createYear,
                cents: Math.round((createAmount ?? 0) * 100),
                estimated: createEstimated ?? false,
              }
            : undefined,
        });
      }
    } catch (e) {
      if (isLicensingTableMissing(e)) setTableMissing(true);
    } finally {
      setLoading(false);
    }
  }, [financingId, readOnly, startCreate, createYear, createAmount, createEstimated]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const togglePaid = (item: Licensing) => {
    if (readOnly) return;
    const doToggle = async (paid: boolean) => {
      try {
        await licensingService.setPaid(item, paid);
        load();
      } catch (e: any) {
        showAlert('Erro', e?.message ?? 'Tente novamente');
      }
    };
    if (item.paidDate != null) {
      showConfirm('Desfazer pagamento?', 'O licenciamento volta a ficar em aberto.', 'Desfazer', () => doToggle(false));
    } else {
      doToggle(true);
    }
  };

  const final = plateFinal(carPlate);

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: insets.top + 4 }]}>
        <TouchableOpacity activeOpacity={0.75} onPress={() => navigation.goBack()} style={styles.backBtn} accessibilityLabel="Voltar">
          <Ionicons name="chevron-back" size={28} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Licenciamento</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <SkeletonScreen />
      ) : (
        <ScrollView contentContainerStyle={[{ paddingTop: 4, paddingBottom: TAB_BAR_BOTTOM_OFFSET + 96 }, contentStyle]}>
          {tableMissing ? (
            <FadeInUp index={0}><View style={styles.card}>
              <Text style={styles.cardTitle}>Falta ativar no banco</Text>
              <Text style={styles.cardSub}>
                Rode a migração supabase/migrations/016_licenciamento.sql no SQL Editor do
                Supabase (uma vez só) e volte aqui — a seção Licenciamento passa a funcionar.
              </Text>
            </View></FadeInUp>
          ) : items.length === 0 ? (
            <FadeInUp index={0}><View style={styles.empty}>
              <Ionicons name="document-text-outline" size={52} color={theme.textTertiary} />
              <Text style={styles.emptyTitle}>Nenhum licenciamento cadastrado</Text>
              <Text style={styles.emptySub}>
                {final != null
                  ? `Informe o valor e o vencimento é calculado pelo final ${final} da placa deste carro.`
                  : 'Informe o valor e o vencimento é calculado pelo final da placa do carro.'}
              </Text>
              {!readOnly && (
                <PressableScale
                  onPress={() => setSheet({ existing: null })}
                  style={styles.primaryBtn}
                  accessibilityLabel="Adicionar licenciamento"
                >
                  <Text style={styles.primaryBtnText}>Adicionar licenciamento</Text>
                </PressableScale>
              )}
            </View></FadeInUp>
          ) : (
            <FadeInUp index={0}><View style={styles.card}>
              {items.map((item, idx) => {
                const status = licensingStatus(item);
                const days = daysUntil(item.dueDate);
                const subtitle = item.paidDate != null
                  ? `Pago em ${formatDate(item.paidDate)}`
                  : status === 'overdue'
                    ? `Venceu ${formatDate(item.dueDate)} · há ${Math.abs(days)} ${Math.abs(days) === 1 ? 'dia' : 'dias'}`
                    : days === 0
                      ? 'Vence hoje'
                      : `Vence ${formatDate(item.dueDate)} · em ${days} ${days === 1 ? 'dia' : 'dias'}`;
                return (
                  <View key={item.id}>
                    {idx > 0 && <View style={styles.sep} />}
                    <View style={styles.row}>
                      <PressableScale
                        onPress={() => togglePaid(item)}
                        disabled={readOnly}
                        style={styles.checkBtn}
                        accessibilityLabel={item.paidDate != null ? 'Desfazer pagamento' : 'Marcar como pago'}
                      >
                        <Ionicons
                          name={status === 'paid' ? 'checkmark-circle' : status === 'overdue' ? 'warning' : 'ellipse-outline'}
                          size={26}
                          color={status === 'paid' ? theme.success : status === 'overdue' ? theme.danger : theme.textTertiary}
                        />
                      </PressableScale>
                      <PressableScale
                        onPress={() => { if (!readOnly) setSheet({ existing: item }); }}
                        disabled={readOnly}
                        style={styles.rowBody}
                        accessibilityLabel={`Editar licenciamento ${item.year}`}
                      >
                        <View style={styles.rowMain}>
                          <View style={styles.titleRow}>
                            <Text style={styles.rowTitle} numberOfLines={1}>
                              Licenciamento {item.year}
                            </Text>
                            {status === 'paid' && <StatusPill label="Pago" tone="success" />}
                            {status === 'overdue' && <StatusPill label="Vencido" tone="danger" />}
                            {status === 'open' && days <= 30 && <StatusPill label="Em breve" tone="warning" />}
                          </View>
                          <Text style={styles.rowDate} numberOfLines={1}>{subtitle}</Text>
                        </View>
                        <Text style={styles.rowAmount}>
                          {formatBRL(item.paidAmount ?? item.amount)}
                        </Text>
                        {!readOnly && (
                          <Ionicons name="chevron-forward" size={15} color={theme.textTertiary} />
                        )}
                      </PressableScale>
                    </View>
                  </View>
                );
              })}
            </View></FadeInUp>
          )}
        </ScrollView>
      )}

      {!readOnly && !tableMissing && items.length > 0 && (
        <FabPlus bottom={TAB_BAR_BOTTOM_OFFSET + 16} onPress={() => setSheet({ existing: null })} />
      )}

      <LicensingSheet
        visible={sheet != null}
        financingId={financingId}
        carPlate={carPlate}
        existing={sheet?.existing ?? null}
        existingYears={items.map(i => i.year)}
        initialYear={sheet?.prefill?.year}
        initialCents={sheet?.prefill?.cents}
        estimated={sheet?.prefill?.estimated ?? false}
        onClose={() => setSheet(null)}
        onSaved={() => { setSheet(null); load(); }}
      />
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 10, backgroundColor: theme.bg },
  backBtn: { padding: 4 },
  topTitle: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '800', color: theme.text, letterSpacing: -0.5 },
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18 },
  cardTitle: { fontSize: 19, fontWeight: '800', color: theme.text },
  cardSub: { fontSize: 13, lineHeight: 18, color: theme.textSecondary, marginTop: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  checkBtn: { paddingVertical: 10, paddingRight: 4, flexShrink: 0 },
  rowBody: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  rowTitle: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: theme.text },
  rowDate: { fontSize: 12, color: theme.textSecondary },
  rowAmount: { flexShrink: 0, fontSize: 15, fontWeight: '700', color: theme.text },
  empty: { alignItems: 'center', gap: 10, marginTop: 80, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: theme.text, textAlign: 'center' },
  emptySub: { fontSize: 14, color: theme.textSecondary, textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    backgroundColor: theme.primary, borderRadius: 999,
    paddingHorizontal: 22, paddingVertical: 13, marginTop: 8,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: theme.onPrimary },
});
