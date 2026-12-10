import {cadTransformHudCopy} from './cadTransformHudCopy';

const labels: Record<string, readonly [string, string]> = {
  'en-US': ['Input', 'Current result'],
  'zh-CN': ['输入', '当前结果'],
  'zh-HK': ['輸入', '目前結果'],
  'ja-JP': ['入力', '現在の結果'],
  'de-DE': ['Eingabe', 'Aktuelles Ergebnis'],
  'fr-FR': ['Saisie', 'Résultat actuel'],
  'es-ES': ['Entrada', 'Resultado actual'],
};

export function cadTransformModeCopy(locale: string) {
  const [input, result] = labels[locale] ?? labels['en-US']!;
  const copy = cadTransformHudCopy(locale);
  return {
    input,
    result,
    shortcuts: `G ${copy.translate} · R ${copy.rotate} · S ${copy.scale}`,
  };
}
