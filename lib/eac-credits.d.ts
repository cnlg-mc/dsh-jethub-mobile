/**
 * EAC 积分能力骨架。
 *
 * ⚠️ **运行时未验证**：EAC 协付线没有余额 / 签到端点（用量由中继侧结算，
 * 插件侧读不到）⇒ registry 里 `credits: { balance: false, dailyCheckin: false }`，
 * `provider-credits.ts` 刻意**不接** EAC 分支（客户端能力表从 registry 派生，
 * irty 为 false 时不会发必然失败的请求）。
 *
 * 本文件只放「登录凭证 → 设备码」相关的纯数据归一化，供 device-code
 * 面板/单测复用；真机接入若拿到余额端点，再按其它渠道的格式补 fetcher。
 *
 * @module src/eac-credits.ts
 */
import type { EacCredential } from './eac.js';
/** EAC 无余额端点：余额查询恒返回「查不到」，由 RPC 短路，不发网络。 */
export declare function eacBalanceUnavailable(): null;
/** EAC 无签到端点：签到恒返回该可读原因。 */
export declare const EAC_CHECKIN_UNAVAILABLE = "EAC \u6CA1\u6709\u53EF\u8C03\u7528\u7684\u7B7E\u5230\u7AEF\u70B9\uFF08\u7528\u91CF\u7531\u4E2D\u7EE7\u4FA7\u7ED3\u7B97\uFF09";
/** 面板展示用的打码 token（绝不回显明文）。 */
export declare function maskEacToken(credential: EacCredential | undefined): string;
//# sourceMappingURL=eac-credits.d.ts.map