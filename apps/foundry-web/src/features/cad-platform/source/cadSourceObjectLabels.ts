import type {CadSourceDisplayEntity} from './cadBuildSourceDisplay';

type Entry = {id: string; instance: string; path: readonly number[]};
const displayItem: Record<string, string> = {
  'en-US': 'Display',
  'zh-CN': '显示项',
  'zh-HK': '顯示項',
  'ja-JP': '表示項目',
  'de-DE': 'Anzeige',
  'fr-FR': 'Élément affiché',
  'es-ES': 'Elemento mostrado',
};
const sourceItem: Record<string, string> = {
  'en-US': 'Source item',
  'zh-CN': '来源显示项',
  'zh-HK': '來源顯示項',
  'ja-JP': 'ソース表示項目',
  'de-DE': 'Quellenelement',
  'fr-FR': 'Élément source',
  'es-ES': 'Elemento de origen',
};
const emptyPath: readonly number[] = Object.freeze([]);

const compareText = (first: string, second: string) => first < second ? -1 : first > second ? 1 : 0;

function compareEntries(first: Entry, second: Entry) {
  const instance = compareText(first.instance, second.instance);
  if (instance) return instance;
  const left = first.path, right = second.path;
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length || compareText(first.id, second.id);
}

function primitivePath(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return emptyPath;
  for (let index = 0; index < value.length; index++) {
    if (!Object.hasOwn(value, index) || !Number.isSafeInteger(value[index]) || value[index] < 0) return emptyPath;
  }
  return value;
}

/** Labels describe admitted display leaves. Ordinals distinguish display items,
 * and carry no claim about native object names or instance numbering.
 * Opaque keys are compared only as identities, never parsed or displayed.
 */
export function cadSourceObjectLabels(
  entities: ReadonlyMap<string, CadSourceDisplayEntity>,
  locale = 'en-US',
): ReadonlyMap<string, string> {
  const groups = new Map<string, Entry[]>();
  const fallback = Object.hasOwn(sourceItem, locale) ? sourceItem[locale] : sourceItem['en-US'];
  for (const [id, entity] of entities) {
    // Older display descriptors may lack expansion metadata. Missing fields
    // remain generic display information and never become fabricated names.
    const fields = entity && typeof entity === 'object' ? entity as Partial<CadSourceDisplayEntity> : {};
    const type = typeof fields.entityType === 'string' && fields.entityType.trim() ? fields.entityType : '';
    const handle = typeof fields.handle === 'string' && fields.handle.trim() ? fields.handle : '';
    const label = handle ? `${type || fallback} · ${handle}` : type || fallback;
    const entry: Entry = {id, instance: typeof fields.sourceInstanceKey === 'string' ? fields.sourceInstanceKey : '',
      path: primitivePath(fields.primitivePath)};
    const group = groups.get(label);
    if (group) group.push(entry);
    else groups.set(label, [entry]);
  }
  const labels = new Map<string, string>();
  const caption = Object.hasOwn(displayItem, locale) ? displayItem[locale] : displayItem['en-US'];
  for (const [label, group] of groups) {
    if (group.length === 1) {
      labels.set(group[0].id, label);
      continue;
    }
    group.sort(compareEntries).forEach((entry, index) => labels.set(entry.id, `${label} · ${caption} ${index + 1}`));
  }
  return labels;
}
