import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, TextInput, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { FinancingWithInstallments, FuelFillup } from '../types';
import { financingService } from '../services/financingService';
import { imageService } from '../services/imageService';
import { fuelService } from '../services/fuelService';
import { fuelCalculator } from '../services/fuelCalculator';
import { sharingService, FinancingMember } from '../services/sharingService';
import { adminService } from '../services/adminService';
import { RootStackParamList } from '../navigation';
import { showAlert, showConfirm } from '../utils/dialogs';
import { haptic, materialStyle, PressableScale } from '../components/ui';
import { CountUpText, FadeInUp, SkeletonScreen } from '../components/animations';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'CarDetails'>;

/**
 * Informações gerais do carro (somente leitura).
 * Destino da setinha no nome do carro; a edição fica no lápis do topo.
 */
export const CarDetailsScreen: React.FC = () => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { financingId, readOnly, ownerUsername } = route.params;

  const [car, setCar] = useState<FinancingWithInstallments | null>(null);
  const [loading, setLoading] = useState(true);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [fuel, setFuel] = useState<FuelFillup[]>([]);
  const [members, setMembers] = useState<FinancingMember[]>([]);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareUsername, setShareUsername] = useState('');
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view');
  const [userSuggestions, setUserSuggestions] = useState<string[]>([]);
  const [sharing, setSharing] = useState(false);

  useFocusEffect(useCallback(() => {
    Promise.all([
      financingService.getById(financingId),
      fuelService.listByCar(financingId).catch(() => [] as FuelFillup[]),
      sharingService.getMembers(financingId).catch(() => [] as FinancingMember[]),
    ])
      .then(([f, fillups, mbrs]) => {
        setCar(f);
        setFuel(fillups);
        setMembers(mbrs);
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [financingId]));

  useEffect(() => {
    let active = true;
    if (car?.carPhotoPath) {
      imageService.getOrCachePhoto(car.carPhotoPath).then(url => { if (active) setPhotoUrl(url); });
    } else {
      setPhotoUrl(null);
    }
    return () => { active = false; };
  }, [car?.carPhotoPath]);

  const handleShare = async () => {
    if (!shareUsername.trim()) { showAlert('Username vazio', 'Digite um username válido'); return; }
    setSharing(true);
    try {
      await sharingService.sendInvite(financingId, shareUsername.trim(), sharePermission);
      setMembers(await sharingService.getMembers(financingId));
      setShareUsername(''); setSharePermission('view'); setUserSuggestions([]); setShowShareModal(false);
    } catch (e: any) {
      showAlert('Erro', e?.message ?? 'Tente novamente');
    } finally {
      setSharing(false);
    }
  };

  const handleTogglePermission = async (member: FinancingMember) => {
    const next: 'view' | 'edit' = member.permission === 'view' ? 'edit' : 'view';
    setMembers(cur => cur.map(m => m.shareId === member.shareId ? { ...m, permission: next } : m));
    try {
      await sharingService.updateMemberPermission(member.shareId, next);
    } catch (e: any) {
      setMembers(cur => cur.map(m => m.shareId === member.shareId ? { ...m, permission: member.permission } : m));
      showAlert('Erro', e?.message ?? 'Não foi possível alterar a permissão');
    }
  };

  const handleRemoveMember = (member: FinancingMember) => {
    showConfirm(`Remover @${member.username}?`, 'Essa pessoa perderá o acesso ao carro.', 'Remover', async () => {
      try {
        await sharingService.removeShare(member.shareId);
        setMembers(cur => cur.filter(m => m.shareId !== member.shareId));
      } catch (e: any) {
        showAlert('Erro', e?.message ?? 'Não foi possível remover');
      }
    });
  };

  if (loading) return <SkeletonScreen />;
  if (!car) {
    return (
      <View style={[styles.container, styles.center]}>
        <Text style={{ color: theme.textSecondary }}>Carro não encontrado</Text>
      </View>
    );
  }

  const last = fuelCalculator.lastSegmentStats(fuel);
  const range = last != null && car.tankLiters ? last.kmL * car.tankLiters : null;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[{ paddingTop: insets.top + 4, paddingBottom: 40 }, contentStyle]}>
        <View style={styles.topBar}>
          <TouchableOpacity activeOpacity={0.75}
            onPress={() => { haptic(); navigation.goBack(); }}
            style={[styles.circleBtn, materialStyle]}
            accessibilityLabel="Voltar"
          >
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }} />
          {!readOnly && (
            <TouchableOpacity activeOpacity={0.75}
              onPress={() => { haptic(); navigation.navigate('EditCar', { financingId }); }}
              style={[styles.circleBtn, materialStyle]}
              accessibilityLabel="Editar carro"
            >
              <Ionicons name="pencil" size={19} color={theme.text} />
            </TouchableOpacity>
          )}
        </View>

        <Text style={styles.largeTitle}>Informações gerais</Text>

        <FadeInUp index={0}><View style={styles.photoWrap}>
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.photo} />
          ) : (
            <View style={[styles.photo, styles.photoPlaceholder]}>
              <Ionicons name="car-sport" size={56} color={theme.text} />
            </View>
          )}
        </View></FadeInUp>

        <FadeInUp index={1}><View style={styles.heroCard}>
          <Text style={styles.heroName} numberOfLines={1}>
            {[car.carName, car.year].filter(Boolean).join(' ')}
          </Text>
          {[car.brand, car.model].filter(Boolean).length > 0 && (
            <Text style={styles.heroSub}>{[car.brand, car.model].filter(Boolean).join(' ')}</Text>
          )}
          <View style={styles.heroSep} />
          <Text style={styles.kmLabel}>Quilometragem atual</Text>
          <CountUpText style={styles.kmValue} value={car.currentKm} format={n => `${Math.round(n).toLocaleString('pt-BR')} km`} />
        </View></FadeInUp>

        <FadeInUp index={2}><View style={styles.card}>
          <Row label="Veículo" value={car.carName} theme={theme} />
          {car.brand ? <Row label="Marca" value={car.brand} theme={theme} /> : null}
          {car.model ? <Row label="Modelo" value={car.model} theme={theme} /> : null}
          {car.year ? <Row label="Ano" value={String(car.year)} theme={theme} /> : null}
          {car.color ? <Row label="Cor" value={car.color} theme={theme} /> : null}
          {car.licensePlate ? <Row label="Placa" value={car.licensePlate} theme={theme} /> : null}
          <Row label="Quilometragem" value={`${car.currentKm.toLocaleString('pt-BR')} km`} theme={theme} />
          {car.tankLiters != null ? (
            <Row label="Tanque" value={`${car.tankLiters.toLocaleString('pt-BR')} L`} theme={theme} />
          ) : null}
          {ownerUsername ? <Row label="Dono" value={`@${ownerUsername}`} theme={theme} /> : null}
        </View></FadeInUp>

        <FadeInUp index={3}><View style={styles.card}>
          <Text style={styles.cardTitle}>Consumo atual</Text>
          {last == null ? (
            <Text style={styles.hint}>Registre abastecimentos com os km rodados para ver o consumo.</Text>
          ) : (
            <>
              <Row label="Consumo" value={`${last.kmL.toFixed(1)} km/L`} theme={theme} />
              {last.costPerKm > 0 && <Row label="Custo por km" value={`${formatBRL(last.costPerKm)}/km`} theme={theme} />}
              {range != null ? (
                <Row label="Autonomia (tanque cheio)" value={`${Math.round(range).toLocaleString('pt-BR')} km`} theme={theme} />
              ) : (
                <Text style={styles.hint}>Informe os litros do tanque (lápis de edição) para estimar a autonomia.</Text>
              )}
            </>
          )}
        </View></FadeInUp>

        {!readOnly && (
          <PressableScale onPress={() => setShowShareModal(true)} style={styles.shareBtn}>
            <Ionicons name="share-social-outline" size={18} color={theme.text} />
            <Text style={styles.shareBtnText}>Compartilhar</Text>
          </PressableScale>
        )}

        {!readOnly && members.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Compartilhado com</Text>
            {members.map((m, idx) => (
              <FadeInUp key={m.shareId} index={idx}><View>
                {idx > 0 && <View style={styles.sep} />}
                <View style={styles.memberRow}>
                  <View style={[styles.memberAvatar, { backgroundColor: theme.primary + '30' }]}>
                    <Ionicons name="person" size={13} color={theme.text} />
                  </View>
                  <Text style={styles.memberUsername}>@{m.username}</Text>
                  <TouchableOpacity activeOpacity={0.75}
                    style={[styles.permissionBadge, m.permission === 'edit' && styles.permissionBadgeEdit]}
                    onPress={() => handleTogglePermission(m)}
                  >
                    <Text style={[styles.permissionBadgeText, m.permission === 'edit' && styles.permissionBadgeTextEdit]}>
                      {m.permission === 'edit' ? 'editar' : 'ver'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.75} onPress={() => handleRemoveMember(m)} style={styles.memberRemoveBtn}>
                    <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
                  </TouchableOpacity>
                </View>
              </View></FadeInUp>
            ))}
          </View>
        )}
      </ScrollView>

      <Modal visible={showShareModal} transparent animationType="fade" onRequestClose={() => { setShowShareModal(false); setShareUsername(''); setUserSuggestions([]); }}>
        <View style={styles.modalOverlay}>
          <View style={styles.shareModal}>
            <Text style={styles.shareModalTitle}>Compartilhar carro</Text>
            <Text style={styles.shareModalSub}>Digite o username de quem você quer compartilhar.</Text>
            <TextInput
              style={styles.shareInput}
              placeholder="username"
              placeholderTextColor={theme.textSecondary}
              value={shareUsername}
              onChangeText={async (v) => {
                setShareUsername(v);
                if (v.trim().length >= 2) setUserSuggestions(await adminService.searchUsernames(v.trim()));
                else setUserSuggestions([]);
              }}
              editable={!sharing}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {userSuggestions.length > 0 && (
              <View style={styles.suggestionsBox}>
                {userSuggestions.map(u => (
                  <TouchableOpacity activeOpacity={0.75} key={u} style={styles.suggestionRow} onPress={() => { setShareUsername(u); setUserSuggestions([]); }}>
                    <Ionicons name="person-circle-outline" size={18} color={theme.text} />
                    <Text style={styles.suggestionUser}>@{u}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <View style={styles.permissionPicker}>
              <Text style={styles.permissionPickerLabel}>Permissão</Text>
              <View style={styles.permissionPickerBtns}>
                <TouchableOpacity activeOpacity={0.75} style={[styles.permissionPickerBtn, sharePermission === 'view' && styles.permissionPickerBtnActive]} onPress={() => setSharePermission('view')}>
                  <Text style={[styles.permissionPickerBtnText, sharePermission === 'view' && styles.permissionPickerBtnTextActive]}>Ver</Text>
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.75} style={[styles.permissionPickerBtn, sharePermission === 'edit' && styles.permissionPickerBtnActive]} onPress={() => setSharePermission('edit')}>
                  <Text style={[styles.permissionPickerBtnText, sharePermission === 'edit' && styles.permissionPickerBtnTextActive]}>Ver e editar</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.shareModalBtns}>
              <TouchableOpacity activeOpacity={0.75} style={styles.shareBtnCancel} onPress={() => { setShowShareModal(false); setShareUsername(''); setUserSuggestions([]); }} disabled={sharing}>
                <Text style={styles.shareBtnCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity activeOpacity={0.75} style={[styles.shareBtnConfirm, (!shareUsername.trim() || sharing) && { opacity: 0.4 }]} onPress={handleShare} disabled={sharing || !shareUsername.trim()}>
                {sharing ? <ActivityIndicator size="small" color={theme.onPrimary} /> : <Text style={styles.shareBtnConfirmText}>Compartilhar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const Row: React.FC<{ label: string; value: string; theme: Theme }> = ({ label, value, theme }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, gap: 12 }}>
    <Text style={{ fontSize: 14, color: theme.textSecondary }}>{label}</Text>
    <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text, flexShrink: 1, textAlign: 'right' }}>{value}</Text>
  </View>
);

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  circleBtn: {
    width: 40, height: 40, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.material, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border,
  },
  largeTitle: {
    fontSize: 32, fontWeight: '800', letterSpacing: -0.6, color: theme.text,
    marginHorizontal: 16, marginTop: 4, marginBottom: 14,
  },
  photoWrap: { marginHorizontal: 16, marginBottom: 12, borderRadius: 24, overflow: 'hidden' },
  photo: { width: '100%', height: 200 },
  photoPlaceholder: { backgroundColor: theme.cardElevated, alignItems: 'center', justifyContent: 'center' },
  heroCard: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18, gap: 4 },
  heroName: { fontSize: 19, fontWeight: '800', color: theme.text },
  heroSub: { fontSize: 14, color: theme.textSecondary },
  heroSep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 10 },
  kmLabel: { fontSize: 14, color: theme.textSecondary },
  kmValue: { fontSize: 36, fontWeight: '800', letterSpacing: -0.6, color: theme.text },
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18 },
  cardTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: theme.textSecondary, textTransform: 'uppercase', marginBottom: 8 },
  hint: { fontSize: 13, color: theme.textSecondary, lineHeight: 18 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 999, paddingVertical: 14,
  },
  shareBtnText: { fontSize: 15, fontWeight: '700', color: theme.text },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  memberAvatar: { width: 28, height: 28, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  memberUsername: { fontSize: 14, fontWeight: '600', color: theme.text, flex: 1 },
  memberRemoveBtn: { padding: 4 },
  permissionBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: theme.separator, borderWidth: 1, borderColor: theme.border },
  permissionBadgeEdit: { backgroundColor: theme.primary + '25', borderColor: theme.text + '55' },
  permissionBadgeText: { fontSize: 11, fontWeight: '700', color: theme.textSecondary },
  permissionBadgeTextEdit: { color: theme.text },
  modalOverlay: { flex: 1, backgroundColor: '#00000070', alignItems: 'center', justifyContent: 'center', padding: 32 },
  shareModal: { width: '100%', maxWidth: 400, backgroundColor: theme.card, borderRadius: 24, padding: 24, gap: 12 },
  shareModalTitle: { fontSize: 18, fontWeight: '800', color: theme.text },
  shareModalSub: { fontSize: 14, color: theme.textSecondary },
  shareInput: { borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 12, fontSize: 15, color: theme.text, backgroundColor: theme.bg, marginVertical: 8 },
  shareModalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 4 },
  shareBtnCancel: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 16, backgroundColor: theme.bg },
  shareBtnCancelText: { fontSize: 15, fontWeight: '600', color: theme.textSecondary },
  shareBtnConfirm: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', minWidth: 90 },
  shareBtnConfirmText: { fontSize: 15, fontWeight: '700', color: theme.onPrimary },
  suggestionsBox: { backgroundColor: theme.bg, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: theme.border, marginTop: -4 },
  suggestionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.separator },
  suggestionUser: { fontSize: 14, fontWeight: '600', color: theme.text },
  permissionPicker: { gap: 8 },
  permissionPickerLabel: { fontSize: 12, fontWeight: '600', color: theme.textSecondary },
  permissionPickerBtns: { flexDirection: 'row', gap: 8 },
  permissionPickerBtn: { flex: 1, paddingVertical: 8, borderRadius: 16, alignItems: 'center', backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border },
  permissionPickerBtnActive: { backgroundColor: theme.primary + '25', borderColor: theme.text },
  permissionPickerBtnText: { fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  permissionPickerBtnTextActive: { color: theme.text },
});
