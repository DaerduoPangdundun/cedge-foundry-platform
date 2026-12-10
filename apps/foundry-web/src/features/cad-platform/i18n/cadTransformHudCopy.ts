import {cadTransformOrientationCopy} from './cadTransformOrientationCopy';
import {cadTransformPivotCopy} from './cadTransformPivotCopy';
const keys=["translate","rotate","scale","objects","local","global","numericError","scaleError","rangeError","shearError","shortcuts","numericShortcuts","preview"] as const;
type Copy=Record<typeof keys[number],string>&{componentShortcuts:string}&Pick<ReturnType<typeof cadTransformPivotCopy>,'median'|'active'|'bounds'|'individual'>;
const rows:Record<string,readonly string[]>={
 'en-US':["Move","Rotate","Scale","{count} objects","Local","Global","Enter a finite number. A reciprocal of zero is undefined.","Scale must remain positive and within the supported range.","The transform exceeds the supported range.","This transform creates shear that the parameter model cannot represent. Use uniform scaling or another axis.","X / Y / Z: constrain · C: clear constraint · Shift: precision · Ctrl: snap · Enter / Space / LMB: confirm · Esc / RMB: cancel","−: negate · /: reciprocal","Transform preview; confirm to apply the change."],
 'zh-CN':["移动","旋转","缩放","{count} 个物体","局部","全局","请输入有限数值。零没有倒数。","缩放必须大于零，且在允许范围内。","变换超出允许范围。","该变换会产生剪切，当前参数模型无法表达；请使用均匀缩放或调整坐标轴。","X / Y / Z：轴约束 · C：清除约束 · Shift：精细 · Ctrl：吸附 · Enter / Space / 左键：确认 · Esc / 右键：取消","−：取反 · /：倒数","变换预览；确认后应用更改。"],
 'zh-HK':["移動","旋轉","縮放","{count} 個物件","局部","全域","請輸入有限數值。零沒有倒數。","縮放必須大於零，且在允許範圍內。","變換超出允許範圍。","此變換會產生剪切，目前參數模型無法表達；請使用均勻縮放或調整座標軸。","X / Y / Z：軸約束 · C：清除約束 · Shift：精細 · Ctrl：吸附 · Enter / Space / 左鍵：確認 · Esc / 右鍵：取消","−：取反 · /：倒數","變換預覽；確認後套用變更。"],
 'ja-JP':["移動","回転","スケール","{count} オブジェクト","ローカル","グローバル","有限の数値を入力してください。ゼロの逆数は定義されません。","スケールは正の値で、対応範囲内にする必要があります。","変換が対応範囲を超えています。","この変換はパラメーターモデルで表現できないシアーを生じます。均一スケールまたは別の軸を使用してください。","X / Y / Z: 軸を制限 · C: 制限を解除 · Shift: 精密 · Ctrl: スナップ · Enter / Space / 左クリック: 確定 · Esc / 右クリック: キャンセル","−: 符号反転 · /: 逆数","変換プレビュー。確定すると変更を適用します。"],
 'de-DE':["Verschieben","Drehen","Skalieren","{count} Objekte","Lokal","Global","Eine endliche Zahl eingeben. Der Kehrwert von null ist nicht definiert.","Die Skalierung muss positiv und im unterstützten Bereich bleiben.","Die Transformation überschreitet den unterstützten Bereich.","Diese Transformation erzeugt eine nicht darstellbare Scherung. Gleichmäßig skalieren oder eine andere Achse verwenden.","X / Y / Z: Achse · C: Achsenbeschränkung aufheben · Umschalt: Präzision · Strg: Einrasten · Enter / Space / LMT: bestätigen · Esc / RMT: abbrechen","−: Vorzeichen wechseln · /: Kehrwert","Transformationsvorschau; bestätigen, um die Änderung anzuwenden."],
 'fr-FR':["Déplacer","Tourner","Redimensionner","{count} objets","Local","Global","Saisissez un nombre fini. L’inverse de zéro n’est pas défini.","L’échelle doit rester positive et dans la plage prise en charge.","La transformation dépasse la plage prise en charge.","Cette transformation produit un cisaillement non représentable. Utilisez une échelle uniforme ou un autre axe.","X / Y / Z : axe · C : supprimer la contrainte · Maj : précision · Ctrl : aimantation · Entrée / Space / clic gauche : confirmer · Échap / clic droit : annuler","− : changer le signe · / : inverse","Aperçu de la transformation ; confirmez pour appliquer la modification."],
 'es-ES':["Mover","Rotar","Escalar","{count} objetos","Local","Global","Introduce un número finito. El recíproco de cero no está definido.","La escala debe ser positiva y estar dentro del rango admitido.","La transformación supera el rango admitido.","Esta transformación genera una cizalla no representable. Usa una escala uniforme u otro eje.","X / Y / Z: eje · C: quitar restricción · Mayús: precisión · Ctrl: ajuste · Intro / Space / clic izquierdo: confirmar · Esc / clic derecho: cancelar","−: cambiar signo · /: recíproco","Vista previa de transformación; confirma para aplicar el cambio."],
};
const scaleComponentShortcuts: Record<string, string> = {
  "en-US": "Tab: next component · Ctrl Tab: previous component · Shift Tab: toggle snap",
  "zh-CN": "Tab：下一个分量 · Ctrl Tab：上一个分量 · Shift Tab：切换吸附",
  "zh-HK": "Tab：下一個分量 · Ctrl Tab：上一個分量 · Shift Tab：切換吸附",
  "ja-JP": "Tab: 次の成分 · Ctrl Tab: 前の成分 · Shift Tab: スナップ切替",
  "de-DE": "Tab: nächste Komponente · Strg Tab: vorherige Komponente · Umschalt Tab: Einrasten umschalten",
  "fr-FR": "Tab : composante suivante · Ctrl Tab : composante précédente · Maj Tab : basculer l’alignement",
  "es-ES": "Tab: componente siguiente · Ctrl Tab: componente anterior · Mayús Tab: alternar ajuste"
};
export function cadScaleComponentShortcuts(locale: string): string {
 return scaleComponentShortcuts[locale] ?? scaleComponentShortcuts['en-US']!;
}
export function cadTransformHudCopy(locale:string):Copy{
 const values=rows[locale]??rows['en-US'];
 const {global,local}=cadTransformOrientationCopy(locale);
 const {median,active,bounds,individual}=cadTransformPivotCopy(locale);
 return {...Object.fromEntries(keys.map((key,index)=>[key,values[index]])),global,local,median,active,bounds,individual,componentShortcuts:cadScaleComponentShortcuts(locale)} as Copy;
}
