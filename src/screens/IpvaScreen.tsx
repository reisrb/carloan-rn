import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import {
  Ipva, IpvaInstallment, ipvaInstallmentStatus, ipvaNextInstallment,
  ipvaPaidTotal, ipvaRemainingTotal,
} from '../types';
import { ipvaService, isIpvaTableMissing } from '../services/ipvaService';
import { financingService } from '../services/financingService';
import { plateFinal } from '../utils/ipvaCalendar';
import { daysUntil, formatDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { IpvaPlanSheet } from '../components/IpvaPlanSheet';
import { IpvaInstallmentSheet } from '../components/IpvaInstallmentSheet';
import { AnimatedProgress, CountUpText, FadeInUp, SkeletonScreen } from '../components/animations';
import { FabPlus, PressableScale, StatusPill } from '../components/ui';
import { RootStackParamList, TAB_BAR_BOTTOM_OFFSET } from '../navigation';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'Ipva'>;

/**
 * IPVA of one car, year by year, with installments that behave like the
 * financing ones: tap a row to edit value/due/paid date, tap the circle
 * to mark paid or undo in one touch. Due dates are generated from the
 * car's plate final (SP calendar) in the plan sheet.
 */
export const IpvaScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { financingId, readOnly, startCreate, createYear, createTotal, createEstimated } = route.params;

  const [ipvas, setIpvas] = useState<Ipva[]>([]);
  const [carPlate, setCarPlate] = useState('');
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [planSheet, setPlanSheet] = useState<{
    existing: Ipva | null;
    prefill?: { year: number; totalCents: number; estimated: boolean };
  } | null>(null);
  const [editingInstallment, setEditingInstallment] = useState<{ inst: IpvaInstallment; totalCount: number } | null>(null);
  const autoOpened = useRef(false);

  const load = useCallback(async () => {
    try {
      const [list, car] = await Promise.all([
        ipvaService.listByCar(financingId),
        financingService.getById(financingId).catch(() => null),
      ]);
      setIpvas(list);
      setCarPlate(car?.licensePlate ?? '');
      setTableMissing(false);
      // Auto-open the create form only for a year with NOTHING
      // registered. A registered year (real value, e.g. IPVA 2027)
      // is never opened as an estimate, recalculated or replaced.
      const createYearFree = createYear == null
        ? list.length === 0
        : !list.some(i => i.year === createYear);
      if (startCreate && !autoOpened.current && createYearFree && !readOnly) {
        autoOpened.current = true;
        setPlanSheet({
          existing: null,
          prefill: createYear != null
            ? {
                year: createYear,
                totalCents: Math.round((createTotal ?? 0) * 100),
                estimated: createEstimated ?? false,
              }
            : undefined,
        });
      }
    } catch (e) {
      if (isIpvaTableMissing(e)) setTableMissing(true);
    } finally {
      setLoading(false);
    }
  }, [financingId, readOnly, startCreate, createYear, createTotal, createEstimated]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const togglePaid = (inst: IpvaInstallment) => {
    if (readOnly) return;
    const doToggle = async (paid: boolean) => {
      try {
        await ipvaService.setPaid(inst, paid);
        load();
      } catch (e: any) {
        showAlert('Erro', e?.message ?? 'Tente novamente');
      }
    };
    if (inst.paidDate != null) {
      showConfirm('Desfazer pagamento?', 'A parcela volta a ficar em aberto.', 'Desfazer', () => doToggle(false));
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
        <Text style={styles.topTitle}>IPVA</Text>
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
                Rode a migração supabase/migrations/015_ipva.sql no SQL Editor do Supabase
                (uma vez só) e volte aqui — a seção IPVA passa a funcionar.
              </Text>
            </View></FadeInUp>
          ) : ipvas.length === 0 ? (
            <FadeInUp index={0}><View style={styles.empty}>
              <Ionicons name="receipt-outline" size={52} color={theme.textTertiary} />
              <Text style={styles.emptyTitle}>Nenhum IPVA cadastrado</Text>
              <Text style={styles.emptySub}>
                {final != null
                  ? `Informe o valor total ou das parcelas e os vencimentos são calculados pelo final ${final} da placa deste carro.`
                  : 'Informe o valor total ou das parcelas e o final da placa, e os vencimentos são calculados para você.'}
              </Text>
              {!readOnly && (
                <PressableScale
                  onPress={() => setPlanSheet({ existing: null })}
                  style={styles.primaryBtn}
                  accessibilityLabel="Adicionar IPVA"
                >
                  <Text style={styles.primaryBtnText}>Adicionar IPVA</Text>
                </PressableScale>
              )}
            </View></FadeInUp>
          ) : (
            ipvas.map((ipva, ipvaIndex) => {
              const paid = ipvaPaidTotal(ipva);
              const remaining = ipvaRemainingTotal(ipva);
              const total = paid + remaining;
              const paidCount = ipva.installments.filter(i => i.paidDate != null).length;
              const next = ipvaNextInstallment(ipva);
              return (
                <FadeInUp key={ipva.id} index={ipvaIndex}>
                  <View style={styles.card}>
                    <View style={styles.cardHeader}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.cardTitle}>IPVA {ipva.year}</Text>
                        <Text style={styles.cardSub}>
                          {paidCount} de {ipva.installments.length}{' '}
                          {ipva.installments.length === 1 ? 'cota paga' : 'parcelas pagas'}
                          {ipva.plateFinal != null ? ` · final ${ipva.plateFinal}` : ''}
                        </Text>
                      </View>
                      {!readOnly && (
                        <PressableScale
                          onPress={() => setPlanSheet({ existing: ipva })}
                          style={styles.editBtn}
                          accessibilityLabel={`Editar IPVA ${ipva.year}`}
                        >
                          <Ionicons name="pencil" size={17} color={theme.text} />
                        </PressableScale>
                      )}
                    </View>

                    <CountUpText style={styles.totalValue} value={total} format={formatBRL} />
                    <View style={styles.progressTrack}>
                      <AnimatedProgress
                        progress={total > 0 ? Math.min(1, paid / total) : 0}
                        style={styles.progressFill}
                      />
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Pago {formatBRL(paid)}</Text>
                      <Text style={styles.summaryLabel}>
                        {remaining > 0 ? `Restante ${formatBRL(remaining)}` : 'Quitado'}
                      </Text>
                    </View>
                    {next && (
                      <Text style={styles.nextText}>
                        Próxima: {ipva.installments.length === 1 ? 'cota única' : `parcela ${next.number}`}{' '}
                        de {formatBRL(next.amount)} · vence {formatDate(next.dueDate)}
                      </Text>
                    )}

                    <View style={styles.sep} />
                    {ipva.installments.map(inst => {
                      const status = ipvaInstallmentStatus(inst);
                      const days = daysUntil(inst.dueDate);
                      const subtitle = inst.paidDate != null
                        ? `Pago em ${formatDate(inst.paidDate)}`
                        : status === 'overdue'
                          ? `Venceu ${formatDate(inst.dueDate)} · há ${Math.abs(days)} ${Math.abs(days) === 1 ? 'dia' : 'dias'}`
                          : days === 0
                            ? 'Vence hoje'
                            : `Vence ${formatDate(inst.dueDate)} · em ${days} ${days === 1 ? 'dia' : 'dias'}`;
                      return (
                        <View key={inst.id} style={styles.instRow}>
                          <PressableScale
                            onPress={() => togglePaid(inst)}
                            disabled={readOnly}
                            style={styles.checkBtn}
                            accessibilityLabel={inst.paidDate != null ? 'Desfazer pagamento' : 'Marcar como paga'}
                          >
                            <Ionicons
                              name={status === 'paid' ? 'checkmark-circle' : status === 'overdue' ? 'warning' : 'ellipse-outline'}
                              size={26}
                              color={status === 'paid' ? theme.success : status === 'overdue' ? theme.danger : theme.textTertiary}
                            />
                          </PressableScale>
                          <PressableScale
                            onPress={() => {
                              if (!readOnly) {
                                setEditingInstallment({ inst, totalCount: ipva.installments.length });
                              }
                            }}
                            disabled={readOnly}
                            style={styles.instBody}
                            accessibilityLabel={`Editar parcela ${inst.number}`}
                          >
                            <View style={styles.instMain}>
                              <View style={styles.instTitleRow}>
                                <Text style={styles.instNumber} numberOfLines={1}>
                                  {ipva.installments.length === 1 ? 'Cota única' : `Parcela ${inst.number}`}
                                </Text>
                                {status === 'paid' && <StatusPill label="Paga" tone="success" />}
                                {status === 'overdue' && <StatusPill label="Vencida" tone="danger" />}
                                {status === 'open' && days <= 30 && <StatusPill label="Em breve" tone="warning" />}
                              </View>
                              <Text style={styles.instDate} numberOfLines={1}>{subtitle}</Text>
                            </View>
                            <Text style={styles.instAmount}>
                              {formatBRL(inst.paidAmount ?? inst.amount)}
                            </Text>
                            {!readOnly && (
                              <Ionicons name="chevron-forward" size={15} color={theme.textTertiary} />
                            )}
                          </PressableScale>
                        </View>
                      );
                    })}
                  </View>
                </FadeInUp>
              );
            })
          )}
        </ScrollView>
      )}

      {!readOnly && !tableMissing && ipvas.length > 0 && (
        <FabPlus bottom={TAB_BAR_BOTTOM_OFFSET + 16} onPress={() => setPlanSheet({ existing: null })} />
      )}

      <IpvaPlanSheet
        visible={planSheet != null}
        financingId={financingId}
        carPlate={carPlate}
        existing={planSheet?.existing ?? null}
        existingYears={ipvas.map(i => i.year)}
        initialYear={planSheet?.prefill?.year}
        initialTotalCents={planSheet?.prefill?.totalCents}
        estimated={planSheet?.prefill?.estimated ?? false}
        onClose={() => setPlanSheet(null)}
        onSaved={() => { setPlanSheet(null); load(); }}
      />
      <IpvaInstallmentSheet
        visible={editingInstallment != null}
        installment={editingInstallment?.inst ?? null}
        totalCount={editingInstallment?.totalCount ?? 1}
        onClose={() => setEditingInstallment(null)}
        onSaved={() => { setEditingInstallment(null); load(); }}
      />
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 10, backgroundColor: theme.bg },
  backBtn: { padding: 4 },
  topTitle: { flex: 1, fontSize: 28, fontWeight: '800', color: theme.text, letterSpacing: -0.5 },
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 19, fontWeight: '800', color: theme.text },
  cardSub: { fontSize: 13, color: theme.textSecondary, marginTop: 2 },
  editBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: theme.cardElevated,
    alignItems: 'center', justifyContent: 'center',
  },
  totalValue: { fontSize: 32, fontWeight: '800', letterSpacing: -0.5, color: theme.text, marginTop: 12 },
  progressTrack: {
    height: 8, borderRadius: 4, backgroundColor: theme.cardElevated,
    overflow: 'hidden', marginTop: 12,
  },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: theme.success },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  summaryLabel: { fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  nextText: { fontSize: 13, color: theme.textSecondary, marginTop: 6 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 10 },
  instRow: { flexDirection: 'row', alignItems: 'center' },
  checkBtn: { paddingVertical: 10, paddingRight: 4, flexShrink: 0 },
  instBody: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  instMain: { flex: 1, minWidth: 0, gap: 2 },
  instTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  instNumber: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: theme.text },
  instDate: { fontSize: 12, color: theme.textSecondary },
  instAmount: { flexShrink: 0, fontSize: 15, fontWeight: '700', color: theme.text },
  empty: { alignItems: 'center', gap: 10, marginTop: 80, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: theme.text },
  emptySub: { fontSize: 14, color: theme.textSecondary, textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    backgroundColor: theme.primary, borderRadius: 999,
    paddingHorizontal: 22, paddingVertical: 13, marginTop: 8,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: theme.onPrimary },
});
