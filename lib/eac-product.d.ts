/**
 * EAC（协付渠道）产品配置与协议常量。
 *
 * ## 协议面（照搬 dsh-our-free-model 的 EAC 协付线，运行时未验证）
 *
 * EAC 是由第三方中继承载的「协付」渠道：上游网关在 baseUrl（seal 里解出来的
 * worker/direct 端点）后面，对 OpenAI 兼容的 `/models` 与 `/chat/completions`
 * 提供 SSE 推理。本骨架只搬结构与形状，**没有真实上游凭据、无法真机验证**。
 *
 * 参考实现里的认证细节（本骨架以占位形式登记，运行时未验证）：
 * - 凭据形态：`direct` = 一枚 bearer apiKey；`worker` = 签名网关 + HMAC 共享密钥
 *   （`signSealedRequest` 用 `timestamp \n METHOD \n path \n sha256(body)`）；
 * - 登录：GitHub device-code 流程（`start` 拿 userCode + verificationUri，
 *   `poll` 拿 token），token 作为 `x-ofm-user` 头随请求上传；
 * - 刷新：参考实现没有 OAuth refresh 端点（seal 在每次请求前现解封），
 *   故本渠道**不登记** `SELF_HEAL_REFRESHABLE_PROVIDERS`，走显式豁免；
 * - 模型目录：`GET {base}/models`；
 * - 积分：协付线**没有余额/签到端点**（用量由中继侧结算，插件侧读不到），
 *   故 `credits: { balance: false, dailyCheckin: false }`。
 *
 * ⚠️ 字段值（网关基址、凭据形状、端点路径）是结构占位，**运行时未验证**；
 * 真机接入前必须用真实 seal + 中继实测逐条核对（见 README「运行时未验证」）。
 *
 * @module src/eac-product.ts
 */
/** EAC 产品配置（字段围绕 OpenAI 兼容中继）。 */
export interface EacProduct {
    readonly id: 'eac';
    readonly displayName: string;
    /** OpenAI 兼容中继基址（结构占位，运行时未验证）。 */
    readonly baseUrl: string;
    readonly chatPath: string;
    readonly modelsPath: string;
    readonly chatHeaderTimeoutMs: number;
    readonly chunkTimeoutMs: number;
    readonly catalogTimeoutMs: number;
    /** 单凭据回退 ref。 */
    readonly defaultCredentialRef: string;
    /** device-code 登录起点（结构占位，运行时未验证）。 */
    readonly deviceStartPath: string;
    /** device-code 轮询端点（结构占位，运行时未验证）。 */
    readonly devicePollPath: string;
}
export declare const EAC: EacProduct;
/** 兜底模型目录条目（离线占位；远端优先，运行时未验证）。 */
export interface EacFallbackModel {
    id: string;
    name: string;
    contextWindow: number;
    supportsImage: boolean;
}
/**
 * 兜底目录（**结构占位，运行时未验证**）。
 *
 * 不放空表的理由与 qiniu 一致：冷缓存下空表会让 Jet Hub 把整个 provider
 * 误显示为「已关闭且无模型」，并让「显示列表」开关无从点选。
 */
export declare const EAC_FALLBACK_MODELS: readonly EacFallbackModel[];
/** 该模型是否在本地兜底表里。 */
export declare function isKnownEacModel(id: string): boolean;
export type EacErrorKind = 'rate_limit' | 'quota' | 'auth' | 'server' | 'transport' | 'invalid_request' | 'context_window';
export interface EacErrorInfo {
    kind: EacErrorKind;
    detail: string;
}
/** 从错误体抽人可读片段（禁止整坨 JSON 上屏）。 */
export declare function eacReadableDetail(body: string): string;
/**
 * 把一次失败的 HTTP 响应归类（纯函数，可单测）。
 * 顺序即优先级：上下文超限 → 401/403 认证 → 限流/额度 → 传输 → 形状 → 服务端。
 */
export declare function classifyEacError(status: number, body: string): EacErrorInfo;
//# sourceMappingURL=eac-product.d.ts.map