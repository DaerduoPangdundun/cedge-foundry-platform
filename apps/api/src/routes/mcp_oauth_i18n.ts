import type { IncomingMessage } from 'node:http';

export type McpOAuthLocale = 'zh-CN' | 'zh-HK' | 'en-US' | 'ja-JP' | 'de-DE' | 'fr-FR' | 'es-ES';

const english = {
  pageTitle: 'Cedge · Connect your client', brandSubtitle: 'Secure connection · MCP',
  footer: 'Secure authorization by Cedge · You can revoke this connection in the platform at any time',
  returnTitle: 'Authorization complete', returnBody: 'You have approved this client’s access.',
  returnNote: 'Use the button below to return to your client and finish connecting. This page stays open. Check the client for the connection result.',
  returnButton: 'Return to client', consentFailure: 'Authorization could not be completed. Please try again.',
  clientRequest: 'Client authorization request', accountTitle: 'Connect your AI work companion',
  readAccess: 'Allow access to all projects your account can currently read.',
  readNote: 'Read-only access. Every operation checks your current permissions. You can revoke the connection at any time.',
  accountAccess: 'Allow all projects and tools within your current account permissions.',
  accessNote: 'Every operation checks current permissions. Permission changes and revocation take effect immediately.',
  grantConnect: 'Authorize and connect', cancel: 'Cancel', readCapability: 'Read', writeCapability: 'Modify', computeCapability: 'Compute',
  restrictedAccess: 'Configure computation access for specific resources', exactTitle: 'Which capabilities may this client use?',
  exactIntro: 'wants to connect to Cedge. Choose a project, then its resources and allowed operations.',
  exactDescription: 'Reading and modeling calculations are identified separately. Modeling uses computation resources and creates temporary models while preserving the source drawing. Each operation is bound to the version and data permissions confirmed during authorization. It does not grant access to background tasks or other resources.',
  redirectLabel: 'Return address after authorization', project: 'Project', chooseProject: 'Choose a project', resource: 'Resource', firstProject: 'Choose a project first',
  showNative: 'Show ontology and data sources', allowSelected: 'Allow selected operations', optionsFailure: 'Unable to load authorization options. Reconnect and try again.',
  loadingResources: 'Loading resources…', chooseResource: 'Choose a resource', noResources: 'This project has no resources available for authorization.',
  noOperations: 'This resource currently has no operations available for authorization.', selectResourceOperations: 'Choose a resource and its operations first.',
  loginTitle: 'Sign in to Cedge to connect your client',
  loginIntro: 'Sign in with your platform account. MCP can use the projects, reading, writing, computation and CAD tools permitted by your account.',
  username: 'Username', password: 'Password', loginContinue: 'Sign in and continue', loginFailure: 'Sign-in failed',
  requestFailure: 'The OAuth request could not be completed.'
};

export type McpOAuthCopy = Record<keyof typeof english, string>;
const translations: Record<McpOAuthLocale, McpOAuthCopy> = {
  'en-US': english,
  'zh-CN': {
    pageTitle: 'Cedge · 连接客户端', brandSubtitle: '安全连接 · MCP', footer: '由 Cedge 安全授权 · 你可以随时在平台撤销连接权限',
    returnTitle: '授权已完成', returnBody: '你已确认此客户端的访问权限。', returnNote: '点击下方按钮返回客户端，完成连接。本页会保留，客户端的连接结果以其提示为准。', returnButton: '返回客户端', consentFailure: '无法完成授权，请重试。',
    clientRequest: '客户端授权请求', accountTitle: '连接你的 AI 工作伙伴', readAccess: '允许读取当前账号有权限访问的全部项目。', readNote: '仅授予读取权限。每次操作仍检查当前权限，你可以随时撤销连接。',
    accountAccess: '允许在当前账号权限内使用全部项目与工具。', accessNote: '每次操作仍检查当前权限，权限变化或撤销授权后立即生效。',
    grantConnect: '授权并连接', cancel: '取消', readCapability: '读取', writeCapability: '修改', computeCapability: '计算', restrictedAccess: '另行配置指定资源的计算权限',
    exactTitle: '允许客户端使用哪些能力？', exactIntro: '正在请求连接 Cedge。先选择项目，再选择资源和允许的操作。', exactDescription: '读取与建模计算会分别标明。建模计算会消耗计算资源并生成临时模型，不修改原图。每项操作固定到确认时的版本与数据权限，不会获得后台任务或其他资源的权限。',
    redirectLabel: '授权结果返回', project: '项目', chooseProject: '请选择项目', resource: '资源', firstProject: '请先选择项目', showNative: '显示本体与数据源', allowSelected: '允许所选操作', optionsFailure: '无法读取可授权的内容，请重新连接。',
    loadingResources: '正在读取资源…', chooseResource: '请选择资源', noResources: '该项目没有可授权的资源。', noOperations: '该资源当前没有可授权的操作。', selectResourceOperations: '请先选择资源和操作。',
    loginTitle: '登录 Cedge 以连接客户端', loginIntro: '请使用平台账号登录。MCP 默认可使用你有权限的全部项目、读取、写入、计算与 CAD 工具。', username: '用户名', password: '密码', loginContinue: '登录并继续', loginFailure: '登录失败', requestFailure: 'OAuth 请求未能完成。'
  },
  'zh-HK': {
    pageTitle: 'Cedge · 連接用戶端', brandSubtitle: '安全連接 · MCP', footer: '由 Cedge 安全授權 · 你可隨時在平台撤銷連接權限',
    returnTitle: '授權已完成', returnBody: '你已確認此用戶端的存取權限。', returnNote: '按下方按鈕返回用戶端，完成連接。本頁會保留，連接結果以用戶端提示為準。', returnButton: '返回用戶端', consentFailure: '無法完成授權，請重試。',
    clientRequest: '用戶端授權請求', accountTitle: '連接你的 AI 工作夥伴', readAccess: '允許讀取目前帳戶有權限存取的全部項目。', readNote: '僅授予讀取權限。每次操作仍檢查目前權限，你可隨時撤銷連接。',
    accountAccess: '允許在目前帳戶權限內使用全部項目與工具。', accessNote: '每次操作仍檢查目前權限，權限變更或撤銷授權後即時生效。',
    grantConnect: '授權並連接', cancel: '取消', readCapability: '讀取', writeCapability: '修改', computeCapability: '計算', restrictedAccess: '另行配置指定資源的計算權限',
    exactTitle: '允許用戶端使用哪些能力？', exactIntro: '正在請求連接 Cedge。先選擇項目，再選擇資源和允許的操作。', exactDescription: '讀取與建模計算會分別標明。建模計算會消耗計算資源並產生臨時模型，不修改原圖。每項操作固定到確認時的版本與資料權限，不會獲得後台任務或其他資源的權限。',
    redirectLabel: '授權結果返回', project: '項目', chooseProject: '請選擇項目', resource: '資源', firstProject: '請先選擇項目', showNative: '顯示本體與資料來源', allowSelected: '允許所選操作', optionsFailure: '無法讀取可授權的內容，請重新連接。',
    loadingResources: '正在讀取資源…', chooseResource: '請選擇資源', noResources: '此項目沒有可授權的資源。', noOperations: '此資源目前沒有可授權的操作。', selectResourceOperations: '請先選擇資源和操作。',
    loginTitle: '登入 Cedge 以連接用戶端', loginIntro: '請使用平台帳戶登入。MCP 預設可使用你有權限的全部項目、讀取、寫入、計算與 CAD 工具。', username: '用戶名稱', password: '密碼', loginContinue: '登入並繼續', loginFailure: '登入失敗', requestFailure: 'OAuth 請求未能完成。'
  },
  'ja-JP': {
    pageTitle: 'Cedge · クライアントを接続', brandSubtitle: '安全な接続 · MCP', footer: 'Cedge による安全な認可 · 接続権限はプラットフォームでいつでも取り消せます',
    returnTitle: '認可が完了しました', returnBody: 'このクライアントのアクセスを許可しました。', returnNote: '下のボタンからクライアントに戻り、接続を完了してください。このページは開いたままになります。接続結果はクライアントで確認してください。', returnButton: 'クライアントに戻る', consentFailure: '認可を完了できませんでした。もう一度お試しください。',
    clientRequest: 'クライアントからの認可リクエスト', accountTitle: 'AI の仕事のパートナーを接続', readAccess: '現在のアカウントで閲覧できるすべてのプロジェクトへの読み取りを許可します。', readNote: '読み取り専用の権限です。操作のたびに現在の権限を確認します。接続はいつでも取り消せます。',
    accountAccess: '現在のアカウント権限の範囲で、すべてのプロジェクトとツールの使用を許可します。', accessNote: '操作のたびに現在の権限を確認します。権限の変更や認可の取り消しは直ちに反映されます。',
    grantConnect: '認可して接続', cancel: 'キャンセル', readCapability: '読み取り', writeCapability: '変更', computeCapability: '計算', restrictedAccess: '指定したリソースだけに権限を付与する',
    exactTitle: 'クライアントに許可する操作を選択', exactIntro: 'が Cedge への接続を要求しています。プロジェクト、リソース、許可する操作の順に選択してください。', exactDescription: '読み取りとモデリング計算は区別して表示されます。モデリングは計算リソースを使用して一時モデルを作成し、元の図面を保持します。各操作は認可時に確認したバージョンとデータ権限に固定され、バックグラウンドタスクや他のリソースへの権限は付与されません。',
    redirectLabel: '認可後の戻り先', project: 'プロジェクト', chooseProject: 'プロジェクトを選択', resource: 'リソース', firstProject: '先にプロジェクトを選択', showNative: 'オントロジーとデータソースを表示', allowSelected: '選択した操作を許可', optionsFailure: '認可対象を読み込めませんでした。再接続してください。',
    loadingResources: 'リソースを読み込み中…', chooseResource: 'リソースを選択', noResources: 'このプロジェクトには認可できるリソースがありません。', noOperations: 'このリソースには現在認可できる操作がありません。', selectResourceOperations: '先にリソースと操作を選択してください。',
    loginTitle: 'Cedge にログインしてクライアントを接続', loginIntro: 'プラットフォームのアカウントでログインしてください。MCP はアカウント権限の範囲でプロジェクト、読み取り、書き込み、計算、CAD ツールを使用できます。', username: 'ユーザー名', password: 'パスワード', loginContinue: 'ログインして続行', loginFailure: 'ログインできませんでした', requestFailure: 'OAuth リクエストを完了できませんでした。'
  },
  'de-DE': {
    pageTitle: 'Cedge · Client verbinden', brandSubtitle: 'Sichere Verbindung · MCP', footer: 'Sichere Autorisierung durch Cedge · Sie können die Verbindung jederzeit in der Plattform widerrufen',
    returnTitle: 'Autorisierung abgeschlossen', returnBody: 'Sie haben den Zugriff dieses Clients genehmigt.', returnNote: 'Kehren Sie über die Schaltfläche zum Client zurück, um die Verbindung abzuschließen. Diese Seite bleibt geöffnet. Das Verbindungsergebnis sehen Sie im Client.', returnButton: 'Zurück zum Client', consentFailure: 'Die Autorisierung konnte nicht abgeschlossen werden. Versuchen Sie es erneut.',
    clientRequest: 'Autorisierungsanfrage des Clients', accountTitle: 'Ihren KI-Arbeitspartner verbinden', readAccess: 'Lesezugriff auf alle Projekte erlauben, auf die Ihr Konto derzeit zugreifen darf.', readNote: 'Es wird nur Lesezugriff gewährt. Jede Aktion prüft Ihre aktuellen Berechtigungen. Sie können die Verbindung jederzeit widerrufen.',
    accountAccess: 'Alle Projekte und Werkzeuge innerhalb Ihrer aktuellen Kontoberechtigungen erlauben.', accessNote: 'Jede Aktion prüft die aktuellen Berechtigungen. Änderungen und Widerrufe gelten sofort.',
    grantConnect: 'Autorisieren und verbinden', cancel: 'Abbrechen', readCapability: 'Lesen', writeCapability: 'Ändern', computeCapability: 'Berechnen', restrictedAccess: 'Nur Zugriff auf bestimmte Ressourcen gewähren',
    exactTitle: 'Welche Aktionen darf dieser Client nutzen?', exactIntro: 'möchte sich mit Cedge verbinden. Wählen Sie ein Projekt, seine Ressourcen und die erlaubten Aktionen.', exactDescription: 'Lesen und Modellberechnungen werden getrennt gekennzeichnet. Modellberechnungen verbrauchen Rechenressourcen und erzeugen temporäre Modelle, wobei die Originalzeichnung erhalten bleibt. Jede Aktion ist an die bei der Autorisierung bestätigte Version und die Datenberechtigungen gebunden. Rechte für Hintergrundaufgaben oder andere Ressourcen werden nicht gewährt.',
    redirectLabel: 'Rücksprungadresse nach der Autorisierung', project: 'Projekt', chooseProject: 'Projekt auswählen', resource: 'Ressource', firstProject: 'Zuerst ein Projekt auswählen', showNative: 'Ontologie und Datenquellen anzeigen', allowSelected: 'Ausgewählte Aktionen erlauben', optionsFailure: 'Autorisierungsoptionen konnten nicht geladen werden. Stellen Sie die Verbindung erneut her.',
    loadingResources: 'Ressourcen werden geladen…', chooseResource: 'Ressource auswählen', noResources: 'Dieses Projekt hat keine Ressourcen, die autorisiert werden können.', noOperations: 'Für diese Ressource können derzeit keine Aktionen autorisiert werden.', selectResourceOperations: 'Wählen Sie zuerst eine Ressource und ihre Aktionen.',
    loginTitle: 'Bei Cedge anmelden und Client verbinden', loginIntro: 'Melden Sie sich mit Ihrem Plattformkonto an. MCP kann Projekte sowie Lese-, Schreib-, Berechnungs- und CAD-Werkzeuge im Rahmen Ihrer Berechtigungen nutzen.', username: 'Benutzername', password: 'Passwort', loginContinue: 'Anmelden und fortfahren', loginFailure: 'Anmeldung fehlgeschlagen', requestFailure: 'Die OAuth-Anfrage konnte nicht abgeschlossen werden.'
  },
  'fr-FR': {
    pageTitle: 'Cedge · Connecter votre client', brandSubtitle: 'Connexion sécurisée · MCP', footer: 'Autorisation sécurisée par Cedge · Vous pouvez révoquer cette connexion à tout moment sur la plateforme',
    returnTitle: 'Autorisation terminée', returnBody: 'Vous avez approuvé l’accès de ce client.', returnNote: 'Utilisez le bouton ci-dessous pour revenir au client et terminer la connexion. Cette page reste ouverte. Consultez le client pour connaître le résultat.', returnButton: 'Revenir au client', consentFailure: 'L’autorisation n’a pas pu être terminée. Veuillez réessayer.',
    clientRequest: 'Demande d’autorisation du client', accountTitle: 'Connecter votre partenaire de travail IA', readAccess: 'Autoriser la lecture de tous les projets accessibles à votre compte.', readNote: 'Accès en lecture seule. Chaque opération vérifie vos autorisations actuelles. Vous pouvez révoquer la connexion à tout moment.',
    accountAccess: 'Autoriser tous les projets et outils dans les limites des droits actuels de votre compte.', accessNote: 'Chaque opération vérifie les droits actuels. Les modifications et révocations prennent effet immédiatement.',
    grantConnect: 'Autoriser et connecter', cancel: 'Annuler', readCapability: 'Lire', writeCapability: 'Modifier', computeCapability: 'Calculer', restrictedAccess: 'Limiter l’accès à des ressources précises',
    exactTitle: 'Quelles opérations autoriser pour ce client ?', exactIntro: 'souhaite se connecter à Cedge. Choisissez un projet, ses ressources et les opérations autorisées.', exactDescription: 'La lecture et les calculs de modélisation sont identifiés séparément. La modélisation utilise des ressources de calcul et produit des modèles temporaires tout en préservant le dessin source. Chaque opération reste liée à la version et aux droits sur les données confirmés lors de l’autorisation. Aucun droit sur les tâches en arrière-plan ou d’autres ressources n’est accordé.',
    redirectLabel: 'Adresse de retour après autorisation', project: 'Projet', chooseProject: 'Choisir un projet', resource: 'Ressource', firstProject: 'Choisir d’abord un projet', showNative: 'Afficher l’ontologie et les sources de données', allowSelected: 'Autoriser les opérations sélectionnées', optionsFailure: 'Impossible de charger les options d’autorisation. Veuillez vous reconnecter.',
    loadingResources: 'Chargement des ressources…', chooseResource: 'Choisir une ressource', noResources: 'Ce projet ne contient aucune ressource pouvant être autorisée.', noOperations: 'Aucune opération ne peut actuellement être autorisée pour cette ressource.', selectResourceOperations: 'Choisissez d’abord une ressource et ses opérations.',
    loginTitle: 'Se connecter à Cedge pour connecter votre client', loginIntro: 'Connectez-vous avec votre compte de plateforme. MCP peut utiliser les projets et les outils de lecture, d’écriture, de calcul et de CAO autorisés pour votre compte.', username: 'Nom d’utilisateur', password: 'Mot de passe', loginContinue: 'Se connecter et continuer', loginFailure: 'Échec de la connexion', requestFailure: 'La requête OAuth n’a pas pu être traitée.'
  },
  'es-ES': {
    pageTitle: 'Cedge · Conectar tu cliente', brandSubtitle: 'Conexión segura · MCP', footer: 'Autorización segura de Cedge · Puedes revocar la conexión en la plataforma en cualquier momento',
    returnTitle: 'Autorización completada', returnBody: 'Has aprobado el acceso de este cliente.', returnNote: 'Usa el botón para volver al cliente y completar la conexión. Esta página seguirá abierta. Consulta el resultado en el cliente.', returnButton: 'Volver al cliente', consentFailure: 'No se pudo completar la autorización. Inténtalo de nuevo.',
    clientRequest: 'Solicitud de autorización del cliente', accountTitle: 'Conecta tu compañero de trabajo con IA', readAccess: 'Permitir la lectura de todos los proyectos a los que tu cuenta tiene acceso.', readNote: 'Solo se concede acceso de lectura. Cada operación comprueba tus permisos actuales. Puedes revocar la conexión en cualquier momento.',
    accountAccess: 'Permitir todos los proyectos y herramientas dentro de los permisos actuales de tu cuenta.', accessNote: 'Cada operación comprueba los permisos actuales. Los cambios y la revocación se aplican de inmediato.',
    grantConnect: 'Autorizar y conectar', cancel: 'Cancelar', readCapability: 'Leer', writeCapability: 'Modificar', computeCapability: 'Calcular', restrictedAccess: 'Conceder acceso solo a recursos específicos',
    exactTitle: '¿Qué operaciones puede usar este cliente?', exactIntro: 'quiere conectarse a Cedge. Elige un proyecto, sus recursos y las operaciones permitidas.', exactDescription: 'La lectura y los cálculos de modelado se identifican por separado. El modelado consume recursos de cálculo y genera modelos temporales conservando el dibujo original. Cada operación queda vinculada a la versión y los permisos de datos confirmados durante la autorización. No se conceden permisos sobre tareas en segundo plano ni otros recursos.',
    redirectLabel: 'Dirección de regreso tras la autorización', project: 'Proyecto', chooseProject: 'Elige un proyecto', resource: 'Recurso', firstProject: 'Elige primero un proyecto', showNative: 'Mostrar la ontología y las fuentes de datos', allowSelected: 'Permitir operaciones seleccionadas', optionsFailure: 'No se pudieron cargar las opciones de autorización. Vuelve a conectar.',
    loadingResources: 'Cargando recursos…', chooseResource: 'Elige un recurso', noResources: 'Este proyecto no tiene recursos disponibles para autorizar.', noOperations: 'Este recurso no tiene operaciones disponibles para autorizar en este momento.', selectResourceOperations: 'Elige primero un recurso y sus operaciones.',
    loginTitle: 'Inicia sesión en Cedge para conectar tu cliente', loginIntro: 'Inicia sesión con tu cuenta de la plataforma. MCP puede usar los proyectos y las herramientas de lectura, escritura, cálculo y CAD permitidos para tu cuenta.', username: 'Nombre de usuario', password: 'Contraseña', loginContinue: 'Iniciar sesión y continuar', loginFailure: 'No se pudo iniciar sesión', requestFailure: 'No se pudo completar la solicitud OAuth.'
  }
};

export function mcpOAuthCopy(locale: McpOAuthLocale): McpOAuthCopy { return translations[locale]; }

function supportedLocale(value: string): McpOAuthLocale | undefined {
  const tag = value.trim().toLowerCase();
  if (/^zh(?:-|$)/u.test(tag)) return /^zh-(?:hk|mo|tw|hant)(?:-|$)/u.test(tag) ? 'zh-HK' : 'zh-CN';
  const locales: Record<string, McpOAuthLocale> = { en: 'en-US', ja: 'ja-JP', de: 'de-DE', fr: 'fr-FR', es: 'es-ES' };
  return /^[a-z]{2}(?:-[a-z0-9]{2,8})*$/u.test(tag) ? locales[tag.split('-')[0]] : undefined;
}

/** OAuth ui_locales has priority, followed by the browser's weighted language list. */
export function resolveMcpOAuthLocale(request: Pick<IncomingMessage, 'headers'>, url: URL, issuer: string): McpOAuthLocale {
  const explicit = url.searchParams.get('ui_locales');
  for (const candidate of (explicit ?? '').split(/\s+/u)) {
    const locale = supportedLocale(candidate);
    if (locale) return locale;
  }
  const forwarded = request.headers['x-cedge-ui-locale'];
  if (typeof forwarded === 'string') {
    const locale = supportedLocale(forwarded);
    if (locale) return locale;
  }
  const header = request.headers['accept-language'];
  if (typeof header === 'string') {
    const preferences = header.split(',').slice(0, 32).map((entry, index) => {
      const [tag, ...parameters] = entry.trim().split(';');
      const q = parameters.find(parameter => parameter.trim().startsWith('q='));
      const quality = q === undefined ? 1 : Number(q.trim().slice(2));
      return { locale: supportedLocale(tag), quality, index };
    }).filter(entry => entry.locale && Number.isFinite(entry.quality) && entry.quality > 0 && entry.quality <= 1)
      .sort((left, right) => right.quality - left.quality || left.index - right.index);
    if (preferences[0]?.locale) return preferences[0].locale;
  }
  const hostname = new URL(issuer).hostname.toLowerCase();
  const simplifiedChineseHosts = process.env.PLATFORM_MCP_OAUTH_ZH_CN_HOSTS?.split(',').map(host => host.trim().toLowerCase());
  return simplifiedChineseHosts?.includes(hostname) ? 'zh-CN' : 'en-US';
}
