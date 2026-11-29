/**
 * EAC 凭据结构、过期判定、请求头与 device-code 登录纯函数。
 *
 * ⚠️ **运行时未验证**：本文件照搬 dsh-our-free-model 的 EAC 协付线形状
 * （bearer / worker 签名两模式 + `x-ofm-user` 授权头 + device-code 登录），
 * 但没有真实 seal / 中继凭据，无法真机核对。所有端点与字段是结构占位。
 *
 * @module src/eac.ts
 */
/** 一份可持久化的 EAC 凭据。 */
export interface EacCredential {
    /** 身份本体（与 `AccountPool.findAccountIdByCredential` 一致，必填）。 */
    access_token: string;
    /**
     * 网关模式。
     * - `direct`：bearer `access_token` 直连中继；
     * - `worker`：签名网关，凭据里带 `signing_secret`（结构占位，运行时未验证）。
     */
    mode?: 'direct' | 'worker';
    /** worker 模式的 HMAC 共享密钥（结构占位，运行时未验证）。 */
    signing_secret?: string;
    /** device-code 登录拿到的 GitHub 授权 token（随 `x-ofm-user` 上传）。 */
    user_token?: string;
    /** 毫秒时间戳（字符串或数字；> 1e12 视为毫秒，否则视为秒）。 */
    expires_at?: string | number;
    /** 展示名。 */
    nickname?: string;
}
/** 解析过期时刻（毫秒）；缺失/非法返回 `undefined`。 */
export declare function eacCredentialExpiresAtMs(credential: EacCredential | undefined): number | undefined;
/** 是否过期（读不到过期时间时判未过期，与 qiniu/loomy 一致）。 */
export declare function isEacExpired(credential: EacCredential | undefined): boolean;
/** EAC 无 OAuth refresh 端点（seal 每请求现解封），恒为 false。 */
export declare function isEacRefreshable(_credential?: EacCredential): boolean;
/** 凭据身份串（限流归属用）。 */
export declare function eacIdentityOf(credential: EacCredential | undefined): string;
/**
 * 请求头（结构占位，运行时未验证）。
 *
 * direct 模式：`Authorization: Bearer <access_token>`；
 * worker 模式：不携带凭据明文，只带 HMAC 签名头（此处仅留占位键，
 * 真正的 `signSealedRequest` 需要真实共享密钥，运行时未验证）。
 * 有 `user_token` 时附 `x-ofm-user`（GitHub device-code 授权）。
 */
export declare function eacHeaders(credential: Pick<EacCredential, 'access_token' | 'mode' | 'user_token'>, accept?: 'application/json' | 'text/event-stream'): Record<string, string>;
/** 对话端点全 URL。 */
export declare function eacChatUrl(product?: import("./eac-product.js").EacProduct): string;
/** 模型目录端点全 URL。 */
export declare function eacModelsUrl(product?: import("./eac-product.js").EacProduct): string;
/** device-code 登录起点 URL（结构占位，运行时未验证）。 */
export declare function eacDeviceStartUrl(product?: import("./eac-product.js").EacProduct): string;
/** device-code 轮询 URL（结构占位，运行时未验证）。 */
export declare function eacDevicePollUrl(product?: import("./eac-product.js").EacProduct): string;
/** 模型 id 只去空白，不做前缀剥离/大小写归一。 */
export declare function normalizeEacModelId(raw: string): string;
/** 解析凭据 JSON（不可用返回 undefined）。 */
export declare function parseEacCredential(value: string): EacCredential | undefined;
/** device-code 登录响应（结构占位，运行时未验证）。 */
export interface EacDeviceCode {
    session: string;
    userCode: string;
    verificationUri: string;
    expiresIn: number;
}
/** 解析 `start` 响应（形状守卫；运行时未验证）。 */
export declare function parseEacDeviceCode(body: unknown): EacDeviceCode | undefined;
export type EacPollStatus = 'pending' | 'ok' | 'expired' | 'denied';
/** 解析 `poll` 响应（形状守卫；运行时未验证）。 */
export declare function parseEacPoll(body: unknown): {
    status: 'ok';
    token: string;
    login: string;
} | {
    status: Exclude<EacPollStatus, 'ok'>;
    error?: string;
} | undefined;
//# sourceMappingURL=eac.d.ts.map