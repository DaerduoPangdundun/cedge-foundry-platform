type CadClearTransformCopy = Record<'label' | 'location' | 'rotation' | 'scale', string>;

const rows: Record<string, CadClearTransformCopy> = {
  'en-US': {label: 'Clear transform', location: 'Clear location', rotation: 'Clear rotation', scale: 'Clear scale'},
  'zh-CN': {label: '清除变换', location: '清除位置', rotation: '清除旋转', scale: '清除缩放'},
  'zh-HK': {label: '清除變換', location: '清除位置', rotation: '清除旋轉', scale: '清除縮放'},
  'ja-JP': {label: 'トランスフォームをクリア', location: '位置をクリア', rotation: '回転をクリア', scale: 'スケールをクリア'},
  'de-DE': {label: 'Transformation zurücksetzen', location: 'Position zurücksetzen', rotation: 'Rotation zurücksetzen', scale: 'Skalierung zurücksetzen'},
  'fr-FR': {label: 'Réinitialiser la transformation', location: 'Réinitialiser la position', rotation: 'Réinitialiser la rotation', scale: 'Réinitialiser l’échelle'},
  'es-ES': {label: 'Restablecer transformación', location: 'Restablecer posición', rotation: 'Restablecer rotación', scale: 'Restablecer escala'},
};

export function cadClearTransformCopy(locale: string): CadClearTransformCopy {
  return rows[locale] ?? rows['en-US']!;
}
