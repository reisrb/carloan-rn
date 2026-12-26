import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { InstallmentStatus } from '../types';

export const STATUS_COLORS: Record<InstallmentStatus, string> = {
  paid: '#30D158',
  open: '#8E8E93',
  overdue: '#FF3B30',
};

export const STATUS_LABELS: Record<InstallmentStatus, string> = {
  paid: 'Paga',
  open: 'Em aberto',
  overdue: 'Vencida',
};

export const StatusBadge: React.FC<{ status: InstallmentStatus }> = ({ status }) => (
  <View style={[styles.badge, { borderColor: STATUS_COLORS[status] }]}>
    <Text style={[styles.text, { color: STATUS_COLORS[status] }]}>{STATUS_LABELS[status]}</Text>
  </View>
);

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1.2 },
  text: { fontSize: 12, fontWeight: '700' },
});
