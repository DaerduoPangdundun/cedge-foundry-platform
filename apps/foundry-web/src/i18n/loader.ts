import {
  createI18nFromMessages,
  type I18nApi,
  type Locale,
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
  }
};

const localeLoaders: Record<Locale, () => Promise<Messages>> = {
  "zh-CN": () => import("./locales/zh-CN").then(({ zhCN }) => zhCN),
  "en-US": () => import("./locales/en-US").then(({ enUS }) => enUS),
  "ja-JP": () => import("./locales/ja-JP").then(({ jaJP }) => jaJP),
  "de-DE": () => import("./locales/de-DE").then(({ deDE }) => deDE)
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

export async function loadI18n(locale: Locale): Promise<I18nApi> {
  return createI18nFromMessages(locale, await loadMessages(locale));
}
