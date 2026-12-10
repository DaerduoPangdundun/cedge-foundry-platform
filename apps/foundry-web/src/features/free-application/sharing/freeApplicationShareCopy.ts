const en = {
  share: "Share application", description: "Create and manage access to your published application.", accessDetails: "Access details",
  publicTitle: "Anyone with the link", publicDescription: "No login required. Visitors can use this application and its bound data. Visitor drafts are limited to their current session.",
  version: "Published version", expiry: "Link expires in", days: "days", expiryHint: "Access ends when the link expires, is revoked, or the application is republished.",
  consent: "I authorize link holders to use this application and its bound data.",
  create: "Create link", creating: "Creating…", generated: "Your share link is ready", link: "Share link", copy: "Copy link", copied: "Copied", copyFallback: "Select the link and copy it manually.",
  linkHint: "Save this link now. It is only shown when created.", links: "Manage links", active: "Active", expired: "Expired", revoked: "Revoked", expires: "Expires", revoke: "Revoke", revoking: "Revoking…",
  empty: "No share links yet", emptyHint: "Create a link above to let others open this application.", loading: "Loading links…", retry: "Retry", close: "Done", accessHint: "You can revoke access at any time.", failed: "Something went wrong. Please try again."
};
type Copy = typeof en;
const zh: Copy = {
  share: "分享应用", description: "创建分享链接，管理已发布应用的访问权限。", accessDetails: "访问说明",
  publicTitle: "持有链接即可访问", publicDescription: "无需登录，可使用此应用及其绑定的数据。访客草稿仅在当前访问会话中保留。",
  version: "发布版本", expiry: "链接有效期", days: "天", expiryHint: "链接过期、被撤销或应用重新发布后，访问权限将失效。",
  consent: "我确认向链接持有人开放此应用及其绑定的数据。",
  create: "生成链接", creating: "正在生成…", generated: "分享链接已生成", link: "分享链接", copy: "复制链接", copied: "已复制", copyFallback: "请选中链接并手动复制。",
  linkHint: "请及时保存，完整链接仅在生成时显示。", links: "管理分享链接", active: "有效", expired: "已过期", revoked: "已撤销", expires: "到期时间", revoke: "撤销", revoking: "正在撤销…",
  empty: "暂无分享链接", emptyHint: "生成链接后，其他人即可直接打开此应用。", loading: "正在加载链接…", retry: "重试", close: "完成", accessHint: "可随时撤销访问权限。", failed: "操作失败，请重试。"
};
const hk: Copy = {
  share: "分享應用", description: "建立分享連結，管理已發佈應用的存取權限。", accessDetails: "存取說明",
  publicTitle: "持有連結即可存取", publicDescription: "毋須登入，可使用此應用及其綁定的數據。訪客草稿僅在目前的存取工作階段保留。",
  version: "發佈版本", expiry: "連結有效期", days: "天", expiryHint: "連結到期、被撤銷或應用重新發佈後，存取權限將失效。",
  consent: "我確認向連結持有人開放此應用及其綁定的數據。",
  create: "建立連結", creating: "正在建立…", generated: "分享連結已建立", link: "分享連結", copy: "複製連結", copied: "已複製", copyFallback: "請選取連結並手動複製。",
  linkHint: "請及時儲存，完整連結僅在建立時顯示。", links: "管理分享連結", active: "有效", expired: "已到期", revoked: "已撤銷", expires: "到期時間", revoke: "撤銷", revoking: "正在撤銷…",
  empty: "暫無分享連結", emptyHint: "建立連結後，其他人即可直接開啟此應用。", loading: "正在載入連結…", retry: "重試", close: "完成", accessHint: "可隨時撤銷存取權限。", failed: "操作失敗，請重試。"
};
export function freeApplicationShareCopy(locale: string): Copy { return locale === "zh-HK" ? hk : locale.startsWith("zh") ? zh : en; }
