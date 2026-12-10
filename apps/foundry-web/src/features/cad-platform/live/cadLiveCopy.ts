const en={title:"Live modeling",connection:"Connected",connecting:"Connecting…",reconnecting:"Reconnecting…",unavailable:"This view expired or its authorization is no longer available.",
  waiting:"Waiting for modeling parameters",validating:"Checking parameters and source",building:"Building the OCCT model",ready:"Model updated",failed:"The last modeling operation failed",
  waitingHint:"This page updates automatically when MCP submits parameters or revises this model.",retained:"The last verified model remains visible.",
  history:"Modeling activity",readonly:"Live view · changes are made through MCP",expires:"View expires",copyLink:"Copy link",copied:"Link copied",copyFailed:"Could not copy link",loading:"Loading model…"};
type Copy=typeof en;
const zh:Copy={title:"实时建模",connection:"已连接",connecting:"正在连接…",reconnecting:"正在重新连接…",unavailable:"此查看会话已过期，或当前授权已不可用。",
  waiting:"等待提交建模参数",validating:"正在核验参数与来源",building:"正在生成 OCCT 模型",ready:"模型已更新",failed:"上一次建模操作失败",
  waitingHint:"MCP 提交参数或修改模型后，此页面会自动更新。",retained:"保留显示上一次已验证模型。",
  history:"建模过程",readonly:"实时查看 · 通过 MCP 修改模型",expires:"查看有效期至",copyLink:"复制链接",copied:"链接已复制",copyFailed:"无法复制链接",loading:"正在加载模型…"};
const hk:Copy={...zh,title:"實時建模",connection:"已連線",connecting:"正在連線…",reconnecting:"正在重新連線…",unavailable:"此查看工作階段已過期，或目前授權已無法使用。",
  waiting:"等待提交建模參數",validating:"正在核驗參數與來源",building:"正在生成 OCCT 模型",ready:"模型已更新",failed:"上一次建模操作失敗",waitingHint:"MCP 提交參數或修改模型後，此頁面會自動更新。",retained:"保留顯示上一次已驗證模型。",
  history:"建模過程",readonly:"實時查看 · 透過 MCP 修改模型",expires:"查看有效期至",copyLink:"複製連結",copied:"連結已複製",copyFailed:"無法複製連結",loading:"正在載入模型…"};
export const cadLiveCopy=(locale:string)=>locale==="zh-CN"?zh:locale==="zh-HK"?hk:en;
