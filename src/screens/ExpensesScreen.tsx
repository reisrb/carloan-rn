import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { useCar } from '../contexts/CarContext';
import { Accessory, FixedExpense, FuelFillup, Ipva, Licensing, Maintenance, fuelMonthlyAverage, hasFinancing, ipvaNextInstallment, ipvaPaidTotal, ipvaRemainingTotal, isCurrentMonth, licensingPaidAmount } from '../types';
import { accessoryService } from '../services/accessoryService';
import { maintenanceService } from '../services/maintenanceService';
import { fixedExpenseService } from '../services/fixedExpenseService';
import { fuelService } from '../services/fuelService';
import { ipvaService, isIpvaTableMissing } from '../services/ipvaService';
import { licensingService, isLicensingTableMissing } from '../services/licensingService';
import { formatDate } from '../utils/date';
import { ExportSheet } from '../components/ExportSheet';
import { FipeCard } from '../components/FipeCard';
import { RootStackParamList, TAB_BAR_BOTTOM_OFFSET } from '../navigation';
import { FabPlus, PressableScale, StatusPill, TopPill, TopPillButton } from '../components/ui';
import { AnimatedBar, AnimatedProgress, CountUpText, FadeInUp, SkeletonScreen } from '../components/animations';

type Period = '3m' | '12m' | 'ano';
const PERIODS: { key: Period; label: string; months: number }[] = [
  { key: '3m', label: 'Últimos 3 meses', months: 3 },
  { key: '12m', label: 'Últimos 12 meses', months: 12 },
  { key: 'ano', label: 'Ano atual', months: 12 },
];

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const ExpensesScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const navigation = useNavigation<Nav>();
  const { financingId, readOnly, car, loading, reload } = useCar();
  const [accessories, setAccessories] = useState<Accessory[]>([]);
  const [maintenances, setMaintenances] = useState<Maintenance[]>([]);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([]);
  const [fuel, setFuel] = useState<FuelFillup[]>([]);
  const [ipvas, setIpvas] = useState<Ipva[]>([]);
  const [ipvaTableMissing, setIpvaTableMissing] = useState(false);
  const [licensings, setLicensings] = useState<Licensing[]>([]);
  const [licensingTableMissing, setLicensingTableMissing] = useState(false);
  const [exportHtml, setExportHtml] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('3m');

  useFocusEffect(useCallback(() => {
    reload().catch(() => null);
    accessoryService.listByCar(financingId).then(setAccessories).catch(() => null);
    maintenanceService.listByCar(financingId).then(setMaintenances).catch(() => null);
    fixedExpenseService.listByCar(financingId).then(setFixedExpenses).catch(() => null);
    fuelService.listByCar(financingId).then(setFuel).catch(() => null);
    ipvaService.listByCar(financingId)
      .then(list => { setIpvas(list); setIpvaTableMissing(false); })
      .catch(e => { if (isIpvaTableMissing(e)) setIpvaTableMissing(true); });
    licensingService.listByCar(financingId)
      .then(list => { setLicensings(list); setLicensingTableMissing(false); })
      .catch(e => { if (isLicensingTableMissing(e)) setLicensingTableMissing(true); });
  }, [financingId, reload]));

  if (loading || !car) {
    return <SkeletonScreen />;
  }

  const installments = car.installments;
  // Recurring parcela value — this month's installment (paid or not), else next unpaid, else first.
  const monthInstallmentAmount =
    installments.find(isCurrentMonth)?.amount
    ?? installments.find(i => !i.payment)?.amount
    ?? installments[0]?.amount
    ?? 0;
  const fixedSum = fixedExpenses.reduce((s, e) => s + e.value, 0);
  const otherMonthly = car.monthlyCost;
  const fuelAvg = fuelMonthlyAverage(fuel);
  const ipvaMonthAmount = ipvas
    .flatMap(i => i.installments)
    .filter(inst => {
      const due = new Date(inst.dueDate);
      const nowD = new Date();
      return due.getFullYear() === nowD.getFullYear() && due.getMonth() === nowD.getMonth();
    })
    .reduce((sum, inst) => sum + (inst.paidAmount ?? inst.amount), 0);
  const licensingMonthAmount = licensings
    .filter(l => {
      const due = new Date(l.dueDate);
      const nowD = new Date();
      return due.getFullYear() === nowD.getFullYear() && due.getMonth() === nowD.getMonth();
    })
    .reduce((sum, l) => sum + (l.paidAmount ?? l.amount), 0);
  const monthly = monthInstallmentAmount + ipvaMonthAmount + licensingMonthAmount + fixedSum + otherMonthly + fuelAvg;

  const paidInstallments = installments.reduce((s, i) => s + (i.payment?.paidAmount ?? 0), 0);
  const accTotal = accessories.reduce((s, a) => s + a.value, 0);
  const maintTotal = maintenances.filter(m => m.status === 'done').reduce((s, m) => s + m.totalValue, 0);
  const fuelTotal = fuel.reduce((s, f) => s + f.totalValue, 0);
  const ipvaPaidAll = ipvas.reduce((sum, i) => sum + ipvaPaidTotal(i), 0);
  const licensingPaidAll = licensings.reduce((sum, l) => sum + licensingPaidAmount(l), 0);
  const accumulated = car.downPayment + paidInstallments + accTotal + maintTotal + fuelTotal + ipvaPaidAll + licensingPaidAll;
  const currentIpva = ipvas.find(i => ipvaNextInstallment(i)) ?? ipvas[0];
  const currentLicensing = licensings.find(l => l.paidDate == null) ?? licensings[0];

  // Period view (fuel + done maintenance + accessories, by their dates)
  const now = new Date();
  const periodStart = period === 'ano'
    ? new Date(now.getFullYear(), 0, 1).getTime()
    : new Date(now.getFullYear(), now.getMonth() - (PERIODS.find(x => x.key === period)!.months - 1), 1).getTime();
  const inPeriod = (ts: number | null, fallback: number) => (ts ?? fallback) >= periodStart;
  const periodFuel = fuel.filter(f => inPeriod(f.date, f.createdAt)).reduce((sum, f) => sum + f.totalValue, 0);
  const periodMaint = maintenances.filter(m => m.status === 'done' && inPeriod(m.serviceDate, m.createdAt)).reduce((sum, m) => sum + m.totalValue, 0);
  const periodAcc = accessories.filter(a => inPeriod(a.date, a.createdAt)).reduce((sum, a) => sum + a.value, 0);
  const ipvaPaidInPeriod = ipvas.flatMap(i => i.installments)
    .filter(inst => inst.paidDate != null && inPeriod(inst.paidDate, inst.paidDate));
  const periodIpva = ipvaPaidInPeriod.reduce((sum, inst) => sum + (inst.paidAmount ?? inst.amount), 0);
  const licensingPaidInPeriod = licensings
    .filter(l => l.paidDate != null && inPeriod(l.paidDate, l.paidDate));
  const periodLicensing = licensingPaidInPeriod.reduce((sum, l) => sum + licensingPaidAmount(l), 0);
  const periodTotal = periodFuel + periodMaint + periodAcc + periodIpva + periodLicensing;
  const periodMonths = period === 'ano' ? now.getMonth() + 1 : PERIODS.find(x => x.key === period)!.months;
  const periodAvg = periodTotal / Math.max(1, periodMonths);
  const periodCount =
    fuel.filter(f => inPeriod(f.date, f.createdAt)).length +
    maintenances.filter(m => m.status === 'done' && inPeriod(m.serviceDate, m.createdAt)).length +
    accessories.filter(a => inPeriod(a.date, a.createdAt)).length +
    ipvaPaidInPeriod.length +
    licensingPaidInPeriod.length;
  const monthBuckets = (() => {
    const buckets: { label: string; total: number }[] = [];
    const count = period === '3m' ? 3 : 12;
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = d.getTime();
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      const within = (ts: number | null, fb: number) => { const t = ts ?? fb; return t >= start && t < end; };
      const total =
        fuel.filter(f => within(f.date, f.createdAt)).reduce((sum, f) => sum + f.totalValue, 0) +
        maintenances.filter(m => m.status === 'done' && within(m.serviceDate, m.createdAt)).reduce((sum, m) => sum + m.totalValue, 0) +
        accessories.filter(a => within(a.date, a.createdAt)).reduce((sum, a) => sum + a.value, 0) +
        ipvas.flatMap(i => i.installments)
          .filter(inst => inst.paidDate != null && within(inst.paidDate, inst.paidDate))
          .reduce((sum, inst) => sum + (inst.paidAmount ?? inst.amount), 0) +
        licensings
          .filter(l => l.paidDate != null && within(l.paidDate, l.paidDate))
          .reduce((sum, l) => sum + licensingPaidAmount(l), 0);
      buckets.push({ label: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), total });
    }
    return buckets;
  })();
  const maxBucket = Math.max(1, ...monthBuckets.map(b => b.total));
  // Category mini cards: wide 2-column grid (never squeezed 3-4 per row).
  const periodCategories = [
    { label: 'Combustível', value: periodFuel },
    { label: 'Manutenção', value: periodMaint },
    ...(periodIpva > 0 ? [{ label: 'IPVA', value: periodIpva }] : []),
    ...(periodLicensing > 0 ? [{ label: 'Licenciamento', value: periodLicensing }] : []),
  ];
  const categoryRows: (typeof periodCategories)[] = [];
  for (let i = 0; i < periodCategories.length; i += 2) {
    categoryRows.push(periodCategories.slice(i, i + 2));
  }

  const exportPdf = () => {
      const row = (l: string, v: number) => `<div class="row"><span>${l}</span><span class="v">${formatBRL(v)}</span></div>`;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
        body{font-family:Arial,sans-serif;margin:24px;color:#000;}
        h1{font-size:22px;margin:0 0 2px;} h2{font-size:13px;text-transform:uppercase;color:#666;margin:20px 0 6px;}
        .row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #eee;font-size:14px;}
        .v{font-weight:bold;} .ttl{border-top:2px solid #333;font-weight:bold;font-size:16px;}
      </style></head><body>
        <h1>${(car.carName || 'Carro').replace(/</g, '&lt;')}</h1>
        <div style="color:#888;font-size:12px;">${[[car.brand, car.model].filter(Boolean).join(' '), car.licensePlate, `${car.currentKm.toLocaleString('pt-BR')} km`].filter(Boolean).join(' &nbsp;·&nbsp; ').replace(/</g, '&lt;')}</div>
        <h2>Gasto mensal</h2>
        ${hasFinancing(car) ? row('Parcela do financiamento', monthInstallmentAmount) : ''}
        ${ipvaMonthAmount > 0 ? row('IPVA (parcela do mês)', ipvaMonthAmount) : ''}
        ${licensingMonthAmount > 0 ? row('Licenciamento (do mês)', licensingMonthAmount) : ''}
        ${fixedExpenses.map(e => row(e.name, e.value)).join('')}
        ${otherMonthly > 0 ? row('Outros (fixo)', otherMonthly) : ''}
        ${fuelAvg > 0 ? row('Gasolina (média/mês)', fuelAvg) : ''}
        <div class="row ttl"><span>Total mensal</span><span>${formatBRL(monthly)}</span></div>
        <h2>Gasto acumulado</h2>
        ${car.downPayment > 0 ? row('Entrada', car.downPayment) : ''}
        ${paidInstallments > 0 ? row('Parcelas pagas', paidInstallments) : ''}
        ${row('Acessórios', accTotal)}
        ${row('Manutenções', maintTotal)}
        ${row('Gasolina', fuelTotal)}
        ${ipvaPaidAll > 0 ? row('IPVA pago', ipvaPaidAll) : ''}
        ${licensingPaidAll > 0 ? row('Licenciamento pago', licensingPaidAll) : ''}
        <div class="row ttl"><span>Total acumulado</span><span>${formatBRL(accumulated)}</span></div>
      </body></html>`;
      setExportHtml(html);
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[{ paddingTop: 4, paddingBottom: TAB_BAR_BOTTOM_OFFSET + 96 }, contentStyle]}>
        <View style={styles.topRow}>
          <View style={{ flex: 1 }} />
          <TopPill>
            <TopPillButton icon="document-text-outline" label="Exportar PDF" onPress={exportPdf} />
            {!readOnly && <TopPillButton icon="add" label="Novo abastecimento" onPress={() => navigation.navigate('Fuel', { financingId, readOnly, currentKm: car.currentKm })} />}
          </TopPill>
        </View>
        <Text style={styles.largeTitle}>Gastos</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {PERIODS.map(pr => (
            <PressableScale key={pr.key} onPress={() => setPeriod(pr.key)} style={[styles.chip, period === pr.key ? styles.chipActive : {}]}>
              <Text style={[styles.chipText, period === pr.key && styles.chipTextActive]}>{pr.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        <FadeInUp index={0}><View style={styles.card}>
          <Text style={styles.periodLabel}>{PERIODS.find(x => x.key === period)!.label.toUpperCase()}</Text>
          <CountUpText style={styles.periodValue} value={periodTotal} format={formatBRL} />
          <View style={styles.chart}>
            {monthBuckets.map((b, i) => (
              <View key={i} style={styles.chartCol}>
                <AnimatedBar index={i} style={[styles.chartBar, { height: Math.max(4, (b.total / maxBucket) * 72), opacity: b.total > 0 ? 1 : 0.25 }]} />
                <Text style={styles.chartLabel}>{b.label}</Text>
              </View>
            ))}
          </View>
          <View style={styles.sep} />
          <Row label="Lançamentos" value={String(periodCount)} theme={theme} />
          <Row label="Média por mês" value={formatBRL(periodAvg)} theme={theme} />
          <View style={styles.splitGrid}>
            {categoryRows.map((row, ri) => (
              <View key={ri} style={styles.splitRow}>
                {row.map(cat => (
                  <View key={cat.label} style={styles.splitBox}>
                    <Text style={styles.splitLabel} numberOfLines={1}>● {cat.label}</Text>
                    <Text style={styles.splitValue} numberOfLines={1}>{formatBRL(cat.value)}</Text>
                  </View>
                ))}
                {/* Odd last card keeps half-grid width, aligned left.
                    A single category overall spans the full width. */}
                {row.length === 1 && periodCategories.length > 1 && <View style={styles.splitSpacer} />}
              </View>
            ))}
          </View>
        </View></FadeInUp>

        <FadeInUp index={1}><View style={[styles.card, styles.hero]}>
          <Text style={styles.heroLabel}>GASTO MENSAL ESTIMADO</Text>
          <CountUpText style={styles.heroValue} value={monthly} format={formatBRL} />
        </View></FadeInUp>

        <Text style={styles.sectionHeader}>FIPE E PREVISÃO</Text>
        <FadeInUp index={2}>
          <FipeCard
            car={car}
            readOnly={readOnly ?? false}
            ipvas={ipvas}
            licensings={licensings}
            onCreateIpva={(year, estimatedTotal) => navigation.navigate('Ipva', {
              financingId,
              readOnly: readOnly ?? false,
              startCreate: true,
              createYear: year,
              createTotal: estimatedTotal,
              createEstimated: true,
            })}
            onCreateLicensing={(year, estimatedAmount) => navigation.navigate('Licensing', {
              financingId,
              readOnly: readOnly ?? false,
              startCreate: true,
              createYear: year,
              createAmount: estimatedAmount,
              createEstimated: true,
            })}
          />
        </FadeInUp>

        <Text style={styles.sectionHeader}>IPVA</Text>
        <FadeInUp index={3}>
          <PressableScale
            onPress={() => navigation.navigate('Ipva', {
              financingId,
              readOnly: readOnly ?? false,
              startCreate: !currentIpva && !ipvaTableMissing,
            })}
            style={styles.card}
            accessibilityLabel="IPVA"
          >
            {ipvaTableMissing ? (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="receipt-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle}>IPVA</Text>
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <Text style={styles.ipvaSub}>
                  Falta ativar no banco: rode a migração 015_ipva.sql no Supabase uma vez só.
                </Text>
              </>
            ) : !currentIpva ? (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="receipt-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle}>IPVA</Text>
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <Text style={styles.ipvaSub}>
                  Adicionar IPVA — informe o valor total ou das parcelas e os vencimentos
                  são calculados pelo final da placa deste carro.
                </Text>
              </>
            ) : (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="receipt-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle}>IPVA {currentIpva.year}</Text>
                  {ipvaNextInstallment(currentIpva)
                    ? <StatusPill label={`${currentIpva.installments.filter(i => i.paidDate != null).length} de ${currentIpva.installments.length} pagas`} tone="neutral" />
                    : <StatusPill label="Quitado" tone="success" />}
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <CountUpText
                  style={styles.ipvaTotal}
                  value={ipvaPaidTotal(currentIpva) + ipvaRemainingTotal(currentIpva)}
                  format={formatBRL}
                />
                <View style={styles.progressTrack}>
                  <AnimatedProgress
                    progress={(() => {
                      const paid = ipvaPaidTotal(currentIpva);
                      const total = paid + ipvaRemainingTotal(currentIpva);
                      return total > 0 ? Math.min(1, paid / total) : 0;
                    })()}
                    style={styles.progressFill}
                  />
                </View>
                <View style={styles.ipvaSummaryRow}>
                  <Text style={styles.ipvaSummary}>Pago {formatBRL(ipvaPaidTotal(currentIpva))}</Text>
                  <Text style={styles.ipvaSummary}>
                    {ipvaRemainingTotal(currentIpva) > 0
                      ? `Restante ${formatBRL(ipvaRemainingTotal(currentIpva))}`
                      : 'Restante R$ 0,00'}
                  </Text>
                </View>
                {ipvaNextInstallment(currentIpva) && (
                  <Text style={styles.ipvaSub}>
                    Próxima: {currentIpva.installments.length === 1
                      ? 'cota única'
                      : `parcela ${ipvaNextInstallment(currentIpva)!.number}`}{' '}
                    de {formatBRL(ipvaNextInstallment(currentIpva)!.amount)} · vence{' '}
                    {formatDate(ipvaNextInstallment(currentIpva)!.dueDate)}
                  </Text>
                )}
              </>
            )}
          </PressableScale>
        </FadeInUp>

        <Text style={styles.sectionHeader}>LICENCIAMENTO</Text>
        <FadeInUp index={4}>
          <PressableScale
            onPress={() => navigation.navigate('Licensing', {
              financingId,
              readOnly: readOnly ?? false,
              startCreate: !currentLicensing && !licensingTableMissing,
            })}
            style={styles.card}
            accessibilityLabel="Licenciamento"
          >
            {licensingTableMissing ? (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="document-text-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle}>Licenciamento</Text>
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <Text style={styles.ipvaSub}>
                  Falta ativar no banco: rode a migração 016_licenciamento.sql no Supabase uma vez só.
                </Text>
              </>
            ) : !currentLicensing ? (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="document-text-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle}>Licenciamento</Text>
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <Text style={styles.ipvaSub}>
                  Adicionar licenciamento — informe o valor e o vencimento é calculado
                  pelo final da placa deste carro.
                </Text>
              </>
            ) : (
              <>
                <View style={styles.ipvaHeader}>
                  <Ionicons name="document-text-outline" size={22} color={theme.text} />
                  <Text style={styles.ipvaTitle} numberOfLines={1}>
                    Licenciamento {currentLicensing.year}
                  </Text>
                  {currentLicensing.paidDate != null
                    ? <StatusPill label="Pago" tone="success" />
                    : <StatusPill label="Em aberto" tone="warning" />}
                  <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                </View>
                <CountUpText
                  style={styles.ipvaTotal}
                  value={currentLicensing.paidAmount ?? currentLicensing.amount}
                  format={formatBRL}
                />
                <Text style={styles.ipvaSub}>
                  {currentLicensing.paidDate != null
                    ? `Pago em ${formatDate(currentLicensing.paidDate)}`
                    : `Vence ${formatDate(currentLicensing.dueDate)} · pelo final da placa do carro`}
                </Text>
              </>
            )}
          </PressableScale>
        </FadeInUp>

        <Text style={styles.sectionHeader}>COMPOSIÇÃO MENSAL</Text>
        <View style={styles.card}>
          {hasFinancing(car) && <Row label="Parcela do financiamento" value={formatBRL(monthInstallmentAmount)} theme={theme} />}
          {ipvaMonthAmount > 0 && <Row label="IPVA (parcela do mês)" value={formatBRL(ipvaMonthAmount)} theme={theme} />}
          {licensingMonthAmount > 0 && <Row label="Licenciamento (do mês)" value={formatBRL(licensingMonthAmount)} theme={theme} />}
          {fixedExpenses.map(e => <Row key={e.id} label={e.name} value={formatBRL(e.value)} theme={theme} />)}
          {otherMonthly > 0 && <Row label="Outros (fixo)" value={formatBRL(otherMonthly)} theme={theme} />}
          {fuelAvg > 0 && <Row label="Gasolina (média/mês)" value={formatBRL(fuelAvg)} theme={theme} />}
          <View style={styles.sep} />
          <TouchableOpacity style={styles.navRow} activeOpacity={0.7} onPress={() => navigation.navigate('MonthlyExpenses', { financingId, readOnly: readOnly ?? false })}>
            <Ionicons name="repeat-outline" size={20} color={theme.text} />
            <Text style={styles.navRowText}>Gerenciar gastos mensais</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionHeader}>GASTO ACUMULADO</Text>
        <View style={styles.card}>
          {car.downPayment > 0 && <Row label="Entrada" value={formatBRL(car.downPayment)} theme={theme} />}
          {paidInstallments > 0 && <Row label="Parcelas pagas" value={formatBRL(paidInstallments)} theme={theme} />}
          <Row label="Acessórios" value={formatBRL(accTotal)} theme={theme} />
          <Row label="Manutenções" value={formatBRL(maintTotal)} theme={theme} />
          <Row label="Gasolina" value={formatBRL(fuelTotal)} theme={theme} />
          {ipvaPaidAll > 0 && <Row label="IPVA pago" value={formatBRL(ipvaPaidAll)} theme={theme} />}
          {licensingPaidAll > 0 && <Row label="Licenciamento pago" value={formatBRL(licensingPaidAll)} theme={theme} />}
          <View style={styles.sep} />
          <Row label="Total" value={formatBRL(accumulated)} theme={theme} bold />
        </View>
      </ScrollView>

      <FabPlus gasStation bottom={TAB_BAR_BOTTOM_OFFSET + 16} onPress={() => navigation.navigate('Fuel', { financingId, readOnly, currentKm: car.currentKm })} />

      <ExportSheet
        visible={exportHtml != null}
        html={exportHtml ?? ''}
        title={`Gastos — ${car.carName}`}
        onClose={() => setExportHtml(null)}
      />
    </View>
  );
};

const Row: React.FC<{ label: string; value: string; theme: Theme; bold?: boolean }> = ({ label, value, theme, bold }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 }}>
    <Text style={{ fontSize: bold ? 15 : 14, fontWeight: bold ? '800' : '400', color: bold ? theme.text : theme.textSecondary }}>{label}</Text>
    <Text style={{ fontSize: bold ? 16 : 14, fontWeight: bold ? '900' : '700', color: theme.text }}>{value}</Text>
  </View>
);

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  exportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'flex-end', marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, backgroundColor: theme.card },
  exportText: { fontSize: 14, fontWeight: '700', color: theme.text },
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18 },
  topRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 6 },
  largeTitle: { fontSize: 36, fontWeight: '800', letterSpacing: -0.6, color: theme.text, marginHorizontal: 16 },
  chipsRow: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  chip: { backgroundColor: theme.card, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 },
  chipActive: { backgroundColor: theme.primary },
  chipText: { fontSize: 14, fontWeight: '700', color: theme.textSecondary },
  chipTextActive: { color: theme.onPrimary },
  periodLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, color: theme.textSecondary },
  periodValue: { fontSize: 36, fontWeight: '800', letterSpacing: -0.6, color: theme.text, marginTop: 4 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 104, marginTop: 16, marginBottom: 8 },
  chartCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' },
  chartBar: { width: 14, borderRadius: 7, backgroundColor: theme.primary },
  chartLabel: { fontSize: 11, color: theme.textSecondary, fontWeight: '600' },
  splitGrid: { gap: 10, marginTop: 12 },
  splitRow: { flexDirection: 'row', gap: 10 },
  splitBox: { flex: 1, minWidth: 0, backgroundColor: theme.cardElevated, borderRadius: 24, padding: 16, gap: 6 },
  splitSpacer: { flex: 1 },
  splitLabel: { fontSize: 13, color: theme.textSecondary, fontWeight: '600' },
  splitValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: theme.text },
  hero: { alignItems: 'center', gap: 4, paddingVertical: 24 },
  heroLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, color: theme.text },
  heroValue: { fontSize: 34, fontWeight: '800', color: theme.text },
  sectionHeader: { fontSize: 12, fontWeight: '700', color: theme.textSecondary, marginHorizontal: 20, marginBottom: 8, letterSpacing: 0.5 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 4 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  navRowText: { flex: 1, fontSize: 15, fontWeight: '600', color: theme.text },
  ipvaHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ipvaTitle: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '800', color: theme.text },
  ipvaTotal: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: theme.text, marginTop: 10 },
  ipvaSub: { fontSize: 13, lineHeight: 18, color: theme.textSecondary, marginTop: 8 },
  ipvaSummaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  ipvaSummary: { fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: theme.cardElevated, overflow: 'hidden', marginTop: 12 },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: theme.success },
});
