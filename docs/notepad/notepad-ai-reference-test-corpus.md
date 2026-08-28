# Notepad AI reference test corpus

This corpus is synthetic and exists only to validate Notepad AI project-reference retrieval. It does not describe real company commitments.

The live `微创报关单对比 demo` project contains three Chinese-English `runtime-notepad` resources:

| Resource | Approximate text size | Distinct retrieval facts |
| --- | ---: | --- |
| `测试资料｜企业退款与售后政策` | 1,023 characters | 30-day physical-goods window; 7-day/10% digital-service rule; ¥3,500 second approval; 5–10 business-day settlement; legal-action escalation |
| `测试资料｜物流配送与签收政策` | 1,005 characters | ¥800 free shipping; ¥35 base freight; 10:30 same-day cutoff; visible damage 24 hours; concealed damage 72 hours; high-value address changes over ¥20,000 require dual verification |
| `测试资料｜账户安全与数据隐私政策` | 1,305 characters | 14-character passwords; 12-hour ordinary sessions; 30-minute privileged idle timeout; 8-hour temporary access; P0 notification in 15 minutes; 180/365-day retention |

## Acceptance queries

1. `高价值订单超过 ¥20,000 后如果修改收货地址，需要怎样的身份验证？`
   - must cite `测试资料｜物流配送与签收政策`;
   - expected answer includes `dual verification`.
2. `数字化服务激活后七天内的退款条件是什么？`
   - must cite `测试资料｜企业退款与售后政策`;
   - expected answer includes usage below 10%.
3. `高权限控制台多久无操作会话失效？`
   - must cite `测试资料｜账户安全与数据隐私政策`;
   - expected answer is 30 minutes.

The browser-backed logistics run retrieved the logistics source and generated a review-only `insertBlocks` proposal. Retrieval evidence remained separate from authored text until explicit acceptance.

The reference-scope acceptance run selected only `测试资料｜物流配送与签收政策`. The request carries that single resource id, Milvus applies the same resource allow-list, and the evidence layer rejects any result outside it. This guards against previously indexed project documents reappearing after the user removes them from the scope.
