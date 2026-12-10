import {
  createI18nFromMessages,
  type I18nApi,
  type Locale,
  type MessageDictionary,
  type MessageKey,
  type Messages
} from "./core";

type BootstrapMessages = Partial<Record<MessageKey, string>>;

const bootstrapMessages: Record<Locale, BootstrapMessages> = {
  "zh-CN": {
    "app.errorBoundary.description": "页面仍在运行，因此可以检查错误，而不会直接变成空白屏幕。",
    "app.errorBoundary.eyebrow": "前端渲染错误",
    "app.errorBoundary.reload": "重新加载",
    "app.errorBoundary.title": "应用视图渲染失败",
    "app.errorBoundary.tryAgain": "重试"
  },
  "zh-HK": {
    "app.errorBoundary.description": "頁面仍在運行，因此可以檢查錯誤，而不會直接變成空白畫面。",
    "app.errorBoundary.eyebrow": "前端渲染錯誤",
    "app.errorBoundary.reload": "重新載入",
    "app.errorBoundary.title": "應用程式畫面渲染失敗",
    "app.errorBoundary.tryAgain": "再試一次"
  },
  "en-US": {
    "app.errorBoundary.description": "The page is still running so the error can be inspected instead of collapsing into a blank screen.",
    "app.errorBoundary.eyebrow": "Frontend render error",
    "app.errorBoundary.reload": "Reload",
    "app.errorBoundary.title": "Application view failed to render",
    "app.errorBoundary.tryAgain": "Try again"
  },
  "ja-JP": {
    "app.errorBoundary.description": "画面は動作を続けています。空白画面にせず、エラー内容を確認できます。",
    "app.errorBoundary.eyebrow": "画面表示エラー",
    "app.errorBoundary.reload": "再読み込み",
    "app.errorBoundary.title": "画面を表示できませんでした",
    "app.errorBoundary.tryAgain": "再試行"
  },
  "de-DE": {
    "app.errorBoundary.description": "Die Seite läuft weiter, damit der Fehler geprüft werden kann, statt in eine leere Ansicht zu fallen.",
    "app.errorBoundary.eyebrow": "Frontend-Renderfehler",
    "app.errorBoundary.reload": "Neu laden",
    "app.errorBoundary.title": "Anwendungsansicht konnte nicht gerendert werden",
    "app.errorBoundary.tryAgain": "Erneut versuchen"
  },
  "fr-FR": {
    "app.errorBoundary.description": "La page reste active afin que vous puissiez examiner l’erreur au lieu d’obtenir un écran vide.",
    "app.errorBoundary.eyebrow": "Erreur d’affichage de l’interface",
    "app.errorBoundary.reload": "Recharger",
    "app.errorBoundary.title": "Impossible d’afficher la vue de l’application",
    "app.errorBoundary.tryAgain": "Réessayer"
  },
  "es-ES": {
    "app.errorBoundary.description": "La página sigue activa para que pueda examinar el error en lugar de quedarse en blanco.",
    "app.errorBoundary.eyebrow": "Error de renderizado de la interfaz",
    "app.errorBoundary.reload": "Volver a cargar",
    "app.errorBoundary.title": "No se pudo mostrar la vista de la aplicación",
    "app.errorBoundary.tryAgain": "Volver a intentarlo"
  }
};

const localeLoaders: Record<Locale, () => Promise<Messages>> = {
  "zh-CN": () => import("./locales/zh-CN").then(({ zhCN }) => zhCN),
  "zh-HK": () => import("./locales/zh-HK").then(({ zhHK }) => zhHK),
  "en-US": () => import("./locales/en-US").then(({ enUS }) => enUS),
  "ja-JP": () => import("./locales/ja-JP").then(({ jaJP }) => jaJP),
  "de-DE": () => import("./locales/de-DE").then(({ deDE }) => deDE),
  "fr-FR": () => import("./locales/fr-FR").then(({ frFR }) => frFR),
  "es-ES": () => import("./locales/es-ES").then(({ esES }) => esES)
};

const messageCache = new Map<Locale, Messages>();
const messagePromises = new Map<Locale, Promise<Messages>>();

export function createInitialI18n(locale: Locale): I18nApi {
  return createI18nFromMessages(locale, messageCache.get(locale) ?? bootstrapMessages[locale]);
}

export function isI18nLoaded(locale: Locale): boolean {
  return messageCache.has(locale);
}

export function loadMessages(locale: Locale): Promise<Messages> {
  const loaded = messageCache.get(locale);
  if (loaded) return Promise.resolve(loaded);

  const pending = messagePromises.get(locale);
  if (pending) return pending;

  const promise = localeLoaders[locale]()
    .then((messages) => {
      messageCache.set(locale, messages);
      messagePromises.delete(locale);
      return messages;
    })
    .catch((error) => {
      messagePromises.delete(locale);
      throw error;
    });
  messagePromises.set(locale, promise);
  return promise;
}

export async function loadI18n(
  locale: Locale,
  loadAdditionalMessages?: (locale: Locale) => Promise<MessageDictionary>
): Promise<I18nApi> {
  const [messages, additional] = await Promise.all([loadMessages(locale), loadAdditionalMessages?.(locale)]);
  return createI18nFromMessages(locale, additional ? { ...messages, ...additional } : messages);
}
