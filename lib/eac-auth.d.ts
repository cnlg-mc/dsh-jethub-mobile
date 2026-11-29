/**
 * EAC 认证服务：凭据保管 + 有效期对账 + device-code 登录形状。
 *
 * ⚠️ **运行时未验证**：EAC 需要 bearer 凭据 + 设备码登录 + 第三方中继，
 * 当前没有真实上游凭据。本服务照搬 qiniu-auth 的静态凭据骨架与
 * dsh-our-free-model 的 device-code 形状，**结构完整但无法真机验证**。
 *
 * 与 qiniu 同格：没有 OAuth refresh 端点（seal 每请求现解封），
 * `refresh*` 只做有效性对账，不假装续期成功；刻意不进
 * `SELF_HEAL_REFRESHABLE_PROVIDERS`（见 credits-balance-self-heal 的豁免表）。
 *
 * @module src/eac-auth.ts
 */
import { Service, type Context } from '@deepseek-ai/cordis';
import { type EacDeviceCode, type EacPollStatus } from './eac.js';
import { type EacProduct } from './eac-product.js';
import { AccountPool } from './account-pool.js';
export interface EacLoginStatus {
    configured: boolean;
    source?: string;
    expiresAt?: number;
    refreshable: boolean;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        /** EAC 认证服务实例。 */
        eacAuth: EacAuth;
    }
}
export interface EacAuthOptions {
    product?: EacProduct;
    serviceName?: string;
    /** device-code HTTP 取数注入点（单测离线；默认 fetch）。运行时未验证。 */
    fetchImpl?: typeof fetch;
}
/**
 * 发起 device-code 登录（结构占位，运行时未验证）。
 *
 * 立即返回 userCode + verificationUri，由前端展示；token 由 {@link pollDeviceCode} 收集。
 */
export declare function startEacDeviceCode(product?: EacProduct, fetchImpl?: typeof fetch): Promise<EacDeviceCode>;
/** 轮询 device-code 授权（结构占位，运行时未验证）。 */
export declare function pollEacDeviceCode(session: string, product?: EacProduct, fetchImpl?: typeof fetch): Promise<{
    status: 'ok';
    token: string;
    login: string;
} | {
    status: Exclude<EacPollStatus, 'ok'>;
    error?: string;
}>;
/** EAC 认证服务。 */
export declare class EacAuth extends Service {
    readonly product: EacProduct;
    readonly credentialRefName: string;
    private readonly fetchImpl;
    constructor(ctx: Context, options?: EacAuthOptions);
    status(pool?: AccountPool): Promise<EacLoginStatus>;
    /** 无 refresh 端点：只做有效性对账，不假装续期成功。 */
    refresh(): Promise<void>;
    /** 按 ref 对账指定账号（RPC account.refresh 的分派目标）。 */
    refreshAccountCredential(refName: string, pool?: AccountPool, accountId?: string): Promise<void>;
    /** 批量对账：不按 enabled、不按 refreshable 过滤（AGENTS.md 铁律）。 */
    refreshAll(pool?: AccountPool): Promise<void>;
    checkExpired(pool?: AccountPool): Promise<boolean>;
    /** 发起 device-code 登录（运行时未验证）。 */
    deviceStart(): Promise<EacDeviceCode>;
    /** 轮询 device-code 授权（运行时未验证）。 */
    devicePoll(session: string): Promise<{
        status: 'ok';
        token: string;
        login: string;
    } | {
        status: Exclude<EacPollStatus, 'ok'>;
        error?: string;
    }>;
}
/** 默认凭据 ref（等价 `EAC.defaultCredentialRef`）。 */
export declare const EAC_DEFAULT_CREDENTIAL_REF: string;
//# sourceMappingURL=eac-auth.d.ts.map