import type { InterfaceImplementationCopy } from "../interface-manager/ontologyInterfaceCopy";

type SupportedLocale = "de-DE" | "en-US" | "ja-JP" | "zh-CN";

export interface ObjectInterfaceEditorCopy {
  actionConstraints: string;
  cancel: string;
  complete: string;
  incomplete: string;
  interfaceParameter: string;
  interfaceActions: string;
  interfaces: string;
  linkMappings: string;
  noActionConstraints: string;
  noLinkConstraints: string;
  noPropertyMappings: string;
  optional: string;
  optionalAction: string;
  optionalMapping: string;
  optionalParameter: string;
  parameterConfiguration: string;
  propertyMappings: string;
  removeInterface: string;
  removeWarning: string;
  requiredAction: string;
  requiredMapping: string;
  requiredParameter: string;
  stagedNotice: string;
  actionParameter: string;
}

const dialogCopy: Record<SupportedLocale, InterfaceImplementationCopy> = {
  "en-US": {
    step: "Step",
    implementationLimitReached: "The implementation count of {count} exceeds this interface limit of {limit}. This change cannot be saved.",
    actionConstraints: "Action type constraints",
    chooseObjectType: "Choose object type",
    close: "Close",
    confirm: "Confirm",
    createLinkType: "Create new link type",
    implementInterface: "Implement an interface",
    implementationOverviewDescription: "Map this object type's properties, links, and actions to the interface contract.",
    linkTypes: "Link types",
    mapping: "Mapping",
    overview: "Overview",
    properties: "Properties",
    satisfyActionConstraints: "Satisfy action type constraints",
    satisfyLinkConstraints: "Satisfy link type constraints",
    selectObjectType: "Select object type",
    mapProperties: "Map properties",
    mapPropertiesDescription: "Map interface properties to compatible object properties.",
    mapLinks: "Map links",
    mapLinksDescription: "Choose concrete link types for interface link constraints.",
    mapActions: "Map actions",
    mapActionsDescription: "Choose concrete action types for interface action constraints.",
    review: "Review",
    selectObjectDescription: "The current object type will implement the selected interface.",
    selectRequiredMapping: "Select required mapping…",
    skipOptional: "Skip optional mapping",
    required: "Required",
    optional: "Optional",
    parameterConfiguration: "Parameter configuration",
    noMappingsRequired: "No mappings are required for this step.",
    readyToImplement: "All required mappings are complete",
    mappingIncomplete: "Required mappings are incomplete",
    propertiesMapped: "properties mapped",
    linksMapped: "links mapped",
    actionsMapped: "actions mapped",
    cancel: "Cancel",
    back: "Back",
    next: "Next",
    implement: "Implement"
  },
  "zh-CN": {
    step: "步骤",
    implementationLimitReached: "实现数量 {count} 已超过当前接口限制 {limit}，无法保存此更改。",
    actionConstraints: "动作类型约束",
    chooseObjectType: "选择对象类型",
    close: "关闭",
    confirm: "确认",
    createLinkType: "创建新关系类型",
    implementInterface: "实现接口",
    implementationOverviewDescription: "将当前对象类型的属性、关系和动作映射到接口契约。",
    linkTypes: "关系类型",
    mapping: "属性映射",
    overview: "概览",
    properties: "属性",
    satisfyActionConstraints: "满足动作类型约束",
    satisfyLinkConstraints: "满足关系类型约束",
    selectObjectType: "选择对象类型",
    mapProperties: "映射属性",
    mapPropertiesDescription: "将接口属性映射到类型兼容的对象属性。",
    mapLinks: "映射关系",
    mapLinksDescription: "为接口关系约束选择具体关系类型。",
    mapActions: "映射动作",
    mapActionsDescription: "为接口动作约束选择具体动作类型。",
    review: "检查",
    selectObjectDescription: "当前对象类型将实现所选接口。",
    selectRequiredMapping: "选择必需映射…",
    skipOptional: "跳过可选映射",
    required: "必需",
    optional: "可选",
    parameterConfiguration: "参数配置",
    noMappingsRequired: "此步骤不需要映射。",
    readyToImplement: "所有必需映射已完成",
    mappingIncomplete: "必需映射尚未完成",
    propertiesMapped: "个属性已映射",
    linksMapped: "个关系已映射",
    actionsMapped: "个动作已映射",
    cancel: "取消",
    back: "返回",
    next: "下一步",
    implement: "实现"
  },
  "ja-JP": {
    step: "ステップ",
    implementationLimitReached: "実装数 {count} がこのインターフェースの上限 {limit} を超えているため、変更を保存できません。",
    actionConstraints: "アクションタイプ制約",
    chooseObjectType: "オブジェクトタイプを選択",
    close: "閉じる",
    confirm: "確定",
    createLinkType: "新しいリンクタイプを作成",
    implementInterface: "インターフェースを実装",
    implementationOverviewDescription: "現在のオブジェクトタイプのプロパティ、リンク、アクションをインターフェース契約にマッピングします。",
    linkTypes: "リンクタイプ",
    mapping: "マッピング",
    overview: "概要",
    properties: "プロパティ",
    satisfyActionConstraints: "アクションタイプ制約を満たす",
    satisfyLinkConstraints: "リンクタイプ制約を満たす",
    selectObjectType: "オブジェクトタイプを選択",
    mapProperties: "プロパティをマッピング",
    mapPropertiesDescription: "インターフェースのプロパティを互換性のあるオブジェクトプロパティにマッピングします。",
    mapLinks: "リンクをマッピング",
    mapLinksDescription: "インターフェースのリンク制約に対応するリンクタイプを選択します。",
    mapActions: "アクションをマッピング",
    mapActionsDescription: "インターフェースのアクション制約に対応するアクションタイプを選択します。",
    review: "確認",
    selectObjectDescription: "現在のオブジェクトタイプが選択したインターフェースを実装します。",
    selectRequiredMapping: "必須マッピングを選択…",
    skipOptional: "任意のマッピングをスキップ",
    required: "必須",
    optional: "任意",
    parameterConfiguration: "パラメーター設定",
    noMappingsRequired: "このステップで必要なマッピングはありません。",
    readyToImplement: "すべての必須マッピングが完了しました",
    mappingIncomplete: "必須マッピングが完了していません",
    propertiesMapped: "件のプロパティをマッピング済み",
    linksMapped: "件のリンクをマッピング済み",
    actionsMapped: "件のアクションをマッピング済み",
    cancel: "キャンセル",
    back: "戻る",
    next: "次へ",
    implement: "実装"
  },
  "de-DE": {
    step: "Schritt",
    implementationLimitReached: "Die Anzahl von {count} Implementierungen überschreitet das Schnittstellenlimit von {limit}. Diese Änderung kann nicht gespeichert werden.",
    actionConstraints: "Aktionstyp-Einschränkungen",
    chooseObjectType: "Objekttyp auswählen",
    close: "Schließen",
    confirm: "Bestätigen",
    createLinkType: "Neuen Linktyp erstellen",
    implementInterface: "Schnittstelle implementieren",
    implementationOverviewDescription: "Ordnen Sie Eigenschaften, Links und Aktionen dieses Objekttyps dem Schnittstellenvertrag zu.",
    linkTypes: "Linktypen",
    mapping: "Zuordnung",
    overview: "Übersicht",
    properties: "Eigenschaften",
    satisfyActionConstraints: "Aktionstyp-Einschränkungen erfüllen",
    satisfyLinkConstraints: "Linktyp-Einschränkungen erfüllen",
    selectObjectType: "Objekttyp auswählen",
    mapProperties: "Eigenschaften zuordnen",
    mapPropertiesDescription: "Ordnen Sie Schnittstelleneigenschaften kompatiblen Objekteigenschaften zu.",
    mapLinks: "Links zuordnen",
    mapLinksDescription: "Wählen Sie konkrete Linktypen für die Link-Einschränkungen der Schnittstelle aus.",
    mapActions: "Aktionen zuordnen",
    mapActionsDescription: "Wählen Sie konkrete Aktionstypen für die Aktionseinschränkungen der Schnittstelle aus.",
    review: "Prüfen",
    selectObjectDescription: "Der aktuelle Objekttyp implementiert die ausgewählte Schnittstelle.",
    selectRequiredMapping: "Erforderliche Zuordnung auswählen…",
    skipOptional: "Optionale Zuordnung überspringen",
    required: "Erforderlich",
    optional: "Optional",
    parameterConfiguration: "Parameterkonfiguration",
    noMappingsRequired: "Für diesen Schritt sind keine Zuordnungen erforderlich.",
    readyToImplement: "Alle erforderlichen Zuordnungen sind vollständig",
    mappingIncomplete: "Erforderliche Zuordnungen sind unvollständig",
    propertiesMapped: "Eigenschaften zugeordnet",
    linksMapped: "Links zugeordnet",
    actionsMapped: "Aktionen zugeordnet",
    cancel: "Abbrechen",
    back: "Zurück",
    next: "Weiter",
    implement: "Implementieren"
  }
};

const editorCopy: Record<SupportedLocale, ObjectInterfaceEditorCopy> = {
  "en-US": {
    actionConstraints: "Action type constraints",
    cancel: "Cancel",
    complete: "Complete",
    incomplete: "Incomplete",
    interfaceParameter: "Interface parameter",
    interfaceActions: "Interface actions",
    interfaces: "Interfaces",
    linkMappings: "Link type mappings",
    noActionConstraints: "This interface has no action type constraints.",
    noLinkConstraints: "This interface has no link type constraints.",
    noPropertyMappings: "This interface has no property mappings.",
    optional: "Optional",
    optionalAction: "Skip optional action",
    optionalMapping: "Skip optional mapping",
    optionalParameter: "Skip optional parameter",
    parameterConfiguration: "Parameter configuration",
    propertyMappings: "Property mappings",
    removeInterface: "Remove interface",
    removeWarning: "This removes the interface implementation and all mappings from this object type. Use Save to publish the change.",
    requiredAction: "Select required action…",
    requiredMapping: "Select required mapping…",
    requiredParameter: "Select required parameter…",
    stagedNotice: "Dropdown changes are staged as Ontology edits. Use Save in the upper-right to publish them.",
    actionParameter: "Action parameter"
  },
  "zh-CN": {
    actionConstraints: "动作类型约束",
    cancel: "取消",
    complete: "映射完整",
    incomplete: "映射不完整",
    interfaceParameter: "接口参数",
    interfaceActions: "接口操作",
    interfaces: "接口",
    linkMappings: "关系类型映射",
    noActionConstraints: "此接口没有动作类型约束。",
    noLinkConstraints: "此接口没有关系类型约束。",
    noPropertyMappings: "此接口没有属性映射。",
    optional: "可选",
    optionalAction: "跳过可选动作",
    optionalMapping: "跳过可选映射",
    optionalParameter: "跳过可选参数",
    parameterConfiguration: "参数配置",
    propertyMappings: "属性映射",
    removeInterface: "移除接口",
    removeWarning: "这会从当前对象类型移除接口实现及全部映射。更改仍需通过右上角“保存”发布。",
    requiredAction: "选择必需动作…",
    requiredMapping: "选择必需映射…",
    requiredParameter: "选择必需参数…",
    stagedNotice: "下拉选择会暂存为本体编辑；请使用右上角“保存”发布更改。",
    actionParameter: "动作参数"
  },
  "ja-JP": {
    actionConstraints: "アクションタイプ制約",
    cancel: "キャンセル",
    complete: "完了",
    incomplete: "未完了",
    interfaceParameter: "インターフェースパラメーター",
    interfaceActions: "インターフェース操作",
    interfaces: "インターフェース",
    linkMappings: "リンクタイプのマッピング",
    noActionConstraints: "このインターフェースにはアクションタイプ制約がありません。",
    noLinkConstraints: "このインターフェースにはリンクタイプ制約がありません。",
    noPropertyMappings: "このインターフェースにはプロパティマッピングがありません。",
    optional: "任意",
    optionalAction: "任意のアクションをスキップ",
    optionalMapping: "任意のマッピングをスキップ",
    optionalParameter: "任意のパラメーターをスキップ",
    parameterConfiguration: "パラメーター設定",
    propertyMappings: "プロパティのマッピング",
    removeInterface: "インターフェースを削除",
    removeWarning: "このオブジェクトタイプからインターフェース実装とすべてのマッピングを削除します。変更を公開するには保存してください。",
    requiredAction: "必須アクションを選択…",
    requiredMapping: "必須マッピングを選択…",
    requiredParameter: "必須パラメーターを選択…",
    stagedNotice: "選択内容は本体の編集として一時保存されます。公開するには右上の保存を使用してください。",
    actionParameter: "アクションパラメーター"
  },
  "de-DE": {
    actionConstraints: "Aktionstyp-Einschränkungen",
    cancel: "Abbrechen",
    complete: "Vollständig",
    incomplete: "Unvollständig",
    interfaceParameter: "Schnittstellenparameter",
    interfaceActions: "Schnittstellenaktionen",
    interfaces: "Schnittstellen",
    linkMappings: "Linktyp-Zuordnungen",
    noActionConstraints: "Diese Schnittstelle enthält keine Aktionstyp-Einschränkungen.",
    noLinkConstraints: "Diese Schnittstelle enthält keine Linktyp-Einschränkungen.",
    noPropertyMappings: "Diese Schnittstelle enthält keine Eigenschaftszuordnungen.",
    optional: "Optional",
    optionalAction: "Optionale Aktion überspringen",
    optionalMapping: "Optionale Zuordnung überspringen",
    optionalParameter: "Optionalen Parameter überspringen",
    parameterConfiguration: "Parameterkonfiguration",
    propertyMappings: "Eigenschaftszuordnungen",
    removeInterface: "Schnittstelle entfernen",
    removeWarning: "Dadurch werden die Schnittstellenimplementierung und alle Zuordnungen von diesem Objekttyp entfernt. Speichern Sie, um die Änderung zu veröffentlichen.",
    requiredAction: "Erforderliche Aktion auswählen…",
    requiredMapping: "Erforderliche Zuordnung auswählen…",
    requiredParameter: "Erforderlichen Parameter auswählen…",
    stagedNotice: "Auswahländerungen werden als Ontologie-Bearbeitungen vorgemerkt. Verwenden Sie oben rechts Speichern, um sie zu veröffentlichen.",
    actionParameter: "Aktionsparameter"
  }
};

function supportedLocale(locale: string): SupportedLocale {
  return locale === "zh-CN" || locale === "ja-JP" || locale === "de-DE" ? locale : "en-US";
}

export function objectInterfaceDialogCopy(locale: string): InterfaceImplementationCopy {
  return dialogCopy[supportedLocale(locale)];
}

export function objectInterfaceEditorCopy(locale: string): ObjectInterfaceEditorCopy {
  return editorCopy[supportedLocale(locale)];
}
