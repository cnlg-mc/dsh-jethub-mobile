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

import { Service, type Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import {
  isEacExpired,
  eacCredentialExpiresAtMs,
  eacIdentityOf,
  parseEacCredential,
  parseEacDeviceCode,
  parseEacPoll,
  eacDevicePollUrl,
  eacDeviceStartUrl,
  type EacCredential,
  type EacDeviceCode,
  type EacPollStatus,
} from './eac.js'
import { EAC, type EacProduct } from './eac-product.js'
import { AccountPool } from './account-pool.js'
import { syncAccountExpiry, type ExpiryAccessors } from './expiry-sync.js'

const EAC_EXPIRY_ACCESSORS: ExpiryAccessors<EacCredential> = {
  expiresAtOf: eacCredentialExpiresAtMs,
  identityOf: eacIdentityOf,
}

export interface EacLoginStatus {
  configured: boolean
  source?: string
  expiresAt?: number
  refreshable: boolean
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** EAC 认证服务实例。 */
    eacAuth: EacAuth
  }
}

export interface EacAuthOptions {
  product?: EacProduct
  serviceName?: string
  /** device-code HTTP 取数注入点（单测离线；默认 fetch）。运行时未验证。 */
  fetchImpl?: typeof fetch
}

/**
 * 发起 device-code 登录（结构占位，运行时未验证）。
 *
 * 立即返回 userCode + verificationUri，由前端展示；token 由 {@link pollDeviceCode} 收集。
 */
export async function startEacDeviceCode(
  product: EacProduct = EAC,
  fetchImpl: typeof fetch = fetch,
): Promise<EacDeviceCode> {
  const response = await fetchImpl(eacDeviceStartUrl(product), { method: 'POST' })
  if (!response.ok) throw new Error(`EAC device-code 起点返回 HTTP ${response.status}`)
  const code = parseEacDeviceCode(await response.json().catch(() => undefined))
  if (code === undefined) throw new Error('EAC device-code 起点返回了无法识别的响应')
  return code
}

/** 轮询 device-code 授权（结构占位，运行时未验证）。 */
export async function pollEacDeviceCode(
  session: string,
  product: EacProduct = EAC,
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { status: 'ok'; token: string; login: string }
  | { status: Exclude<EacPollStatus, 'ok'>; error?: string }
> {
  if (typeof session !== 'string' || session === '' || session.length > 200) {
    throw new Error('EAC 登录会话无效')
  }
  const response = await fetchImpl(eacDevicePollUrl(product), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session }),
  })
  if (!response.ok) throw new Error(`EAC device-code 轮询返回 HTTP ${response.status}`)
  const result = parseEacPoll(await response.json().catch(() => undefined))
  if (result === undefined) throw new Error('EAC device-code 轮询返回了无法识别的状态')
  return result
}

/** EAC 认证服务。 */
export class EacAuth extends Service {
  readonly product: EacProduct
  readonly credentialRefName: string
  private readonly fetchImpl: typeof fetch

  constructor(ctx: Context, options: EacAuthOptions = {}) {
    const product = options.product ?? EAC
    super(ctx, options.serviceName ?? `${product.id}Auth`)
    this.product = product
    this.credentialRefName = product.defaultCredentialRef
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async status(pool?: AccountPool): Promise<EacLoginStatus> {
    if (pool === undefined) {
      const resolved = await this.ctx.credentials
        .resolve(credentialRef(this.credentialRefName)).catch(() => undefined)
      if (resolved === undefined) return { configured: false, refreshable: false }
      const credential = parseEacCredential(resolved.value)
      if (credential === undefined) return { configured: false, refreshable: false }
      const expiresAt = eacCredentialExpiresAtMs(credential)
      return {
        configured: true,
        source: 'device-code',
        refreshable: false,
        ...expiresAt === undefined ? {} : { expiresAt },
      }
    }
    for (const entry of pool.listAccountsByProvider(this.product.id)) {
      const resolved = await this.ctx.credentials
        .resolve(credentialRef(entry.credentialRef)).catch(() => undefined)
      if (resolved === undefined) continue
      const credential = parseEacCredential(resolved.value)
      if (credential === undefined) continue
      const expiresAt = eacCredentialExpiresAtMs(credential)
      return {
        configured: true,
        source: 'device-code',
        refreshable: false,
        ...expiresAt === undefined ? {} : { expiresAt },
      }
    }
    return { configured: false, refreshable: false }
  }

  /** 无 refresh 端点：只做有效性对账，不假装续期成功。 */
  async refresh(): Promise<void> {
    const resolved = await this.ctx.credentials
      .resolve(credentialRef(this.credentialRefName)).catch(() => undefined)
    if (resolved === undefined || parseEacCredential(resolved.value) === undefined) {
      throw new Error(
        `EAC：凭据 ${this.credentialRefName} 不可用。`
        + 'EAC 没有自动续期端点，请在 Jet Hub 的 EAC 面板重新走设备码登录。',
      )
    }
  }

  /** 按 ref 对账指定账号（RPC account.refresh 的分派目标）。 */
  async refreshAccountCredential(
    refName: string,
    pool?: AccountPool,
    accountId?: string,
  ): Promise<void> {
    const resolved = await this.ctx.credentials.resolve(credentialRef(refName)).catch(() => undefined)
    if (resolved === undefined || parseEacCredential(resolved.value) === undefined) {
      throw new Error(`EAC：凭据 ${refName} 不可用或不是合法凭据。`)
    }
    const credential = parseEacCredential(resolved.value)!
    await syncAccountExpiry({
      pool,
      provider: this.product.id,
      credential,
      accessors: EAC_EXPIRY_ACCESSORS,
      ...accountId === undefined ? {} : { accountId },
      tag: '[eac]',
    })
  }

  /** 批量对账：不按 enabled、不按 refreshable 过滤（AGENTS.md 铁律）。 */
  async refreshAll(pool?: AccountPool): Promise<void> {
    if (pool === undefined) return
    for (const entry of pool.listAccountsByProvider(this.product.id)) {
      const resolved = await this.ctx.credentials
        .resolve(credentialRef(entry.credentialRef)).catch(() => undefined)
      const credential = resolved === undefined ? undefined : parseEacCredential(resolved.value)
      if (credential === undefined) {
        this.ctx.logger?.warn?.(`[eac] 账号 ${entry.id} 的凭据 ${entry.credentialRef} 不可用，跳过对账`)
        continue
      }
      await syncAccountExpiry({
        pool,
        provider: this.product.id,
        credential,
        accessors: EAC_EXPIRY_ACCESSORS,
        accountId: entry.id,
        current: {
          ...entry.expiresAt === undefined ? {} : { expiresAt: entry.expiresAt },
          refreshable: entry.refreshable,
        },
        tag: '[eac]',
        warn: (message) => this.ctx.logger?.warn?.(message),
      })
    }
  }

  async checkExpired(pool?: AccountPool): Promise<boolean> {
    const status = await this.status(pool)
    if (!status.configured) return true
    if (status.expiresAt === undefined) return false
    return isEacExpired({ access_token: '', expires_at: status.expiresAt })
  }

  /** 发起 device-code 登录（运行时未验证）。 */
  async deviceStart(): Promise<EacDeviceCode> {
    return startEacDeviceCode(this.product, this.fetchImpl)
  }

  /** 轮询 device-code 授权（运行时未验证）。 */
  async devicePoll(session: string): Promise<
    | { status: 'ok'; token: string; login: string }
    | { status: Exclude<EacPollStatus, 'ok'>; error?: string }
  > {
    return pollEacDeviceCode(session, this.product, this.fetchImpl)
  }
}

/** 默认凭据 ref（等价 `EAC.defaultCredentialRef`）。 */
export const EAC_DEFAULT_CREDENTIAL_REF = EAC.defaultCredentialRef
