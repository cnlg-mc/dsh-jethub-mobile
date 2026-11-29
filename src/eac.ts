/**
 * EAC 凭据结构、过期判定、请求头与 device-code 登录纯函数。
 *
 * ⚠️ **运行时未验证**：本文件照搬 dsh-our-free-model 的 EAC 协付线形状
 * （bearer / worker 签名两模式 + `x-ofm-user` 授权头 + device-code 登录），
 * 但没有真实 seal / 中继凭据，无法真机核对。所有端点与字段是结构占位。
 *
 * @module src/eac.ts
 */

import { EAC } from './eac-product.js'

/** 一份可持久化的 EAC 凭据。 */
export interface EacCredential {
  /** 身份本体（与 `AccountPool.findAccountIdByCredential` 一致，必填）。 */
  access_token: string
  /**
   * 网关模式。
   * - `direct`：bearer `access_token` 直连中继；
   * - `worker`：签名网关，凭据里带 `signing_secret`（结构占位，运行时未验证）。
   */
  mode?: 'direct' | 'worker'
  /** worker 模式的 HMAC 共享密钥（结构占位，运行时未验证）。 */
  signing_secret?: string
  /** device-code 登录拿到的 GitHub 授权 token（随 `x-ofm-user` 上传）。 */
  user_token?: string
  /** 毫秒时间戳（字符串或数字；> 1e12 视为毫秒，否则视为秒）。 */
  expires_at?: string | number
  /** 展示名。 */
  nickname?: string
}

/** 解析过期时刻（毫秒）；缺失/非法返回 `undefined`。 */
export function eacCredentialExpiresAtMs(credential: EacCredential | undefined): number | undefined {
  const raw = credential?.expires_at
  if (raw === undefined) return undefined
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined
  return parsed > 1e12 ? parsed : parsed * 1000
}

/** 是否过期（读不到过期时间时判未过期，与 qiniu/loomy 一致）。 */
export function isEacExpired(credential: EacCredential | undefined): boolean {
  const expiresAt = eacCredentialExpiresAtMs(credential)
  if (expiresAt === undefined) return false
  return expiresAt <= Date.now()
}

/** EAC 无 OAuth refresh 端点（seal 每请求现解封），恒为 false。 */
export function isEacRefreshable(_credential?: EacCredential): boolean {
  return false
}

/** 凭据身份串（限流归属用）。 */
export function eacIdentityOf(credential: EacCredential | undefined): string {
  return typeof credential?.access_token === 'string' ? credential.access_token : ''
}

/**
 * 请求头（结构占位，运行时未验证）。
 *
 * direct 模式：`Authorization: Bearer <access_token>`；
 * worker 模式：不携带凭据明文，只带 HMAC 签名头（此处仅留占位键，
 * 真正的 `signSealedRequest` 需要真实共享密钥，运行时未验证）。
 * 有 `user_token` 时附 `x-ofm-user`（GitHub device-code 授权）。
 */
export function eacHeaders(
  credential: Pick<EacCredential, 'access_token' | 'mode' | 'user_token'>,
  accept: 'application/json' | 'text/event-stream' = 'text/event-stream',
): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept,
    'user-agent': 'dsh-jethub-eac',
  }
  if (credential.mode === 'worker') {
    // 真实实现需 HMAC(timestamp\nMETHOD\npath\nsha256(body))；骨架只声明形状。
    headers['x-eac-mode'] = 'worker'
  } else {
    headers.authorization = `Bearer ${credential.access_token}`
  }
  if (typeof credential.user_token === 'string' && credential.user_token.length > 0) {
    headers['x-ofm-user'] = credential.user_token
  }
  return headers
}

/** 对话端点全 URL。 */
export function eacChatUrl(product = EAC): string {
  return `${product.baseUrl}${product.chatPath}`
}

/** 模型目录端点全 URL。 */
export function eacModelsUrl(product = EAC): string {
  return `${product.baseUrl}${product.modelsPath}`
}

/** device-code 登录起点 URL（结构占位，运行时未验证）。 */
export function eacDeviceStartUrl(product = EAC): string {
  return `${product.baseUrl}${product.deviceStartPath}`
}

/** device-code 轮询 URL（结构占位，运行时未验证）。 */
export function eacDevicePollUrl(product = EAC): string {
  return `${product.baseUrl}${product.devicePollPath}`
}

/** 模型 id 只去空白，不做前缀剥离/大小写归一。 */
export function normalizeEacModelId(raw: string): string {
  return raw.trim()
}

/** 解析凭据 JSON（不可用返回 undefined）。 */
export function parseEacCredential(value: string): EacCredential | undefined {
  try {
    const parsed = JSON.parse(value) as EacCredential
    return typeof parsed === 'object'
      && parsed !== null
      && typeof parsed.access_token === 'string'
      && parsed.access_token.length > 0
      ? parsed
      : undefined
  } catch {
    return undefined
  }
}

/** device-code 登录响应（结构占位，运行时未验证）。 */
export interface EacDeviceCode {
  session: string
  userCode: string
  verificationUri: string
  expiresIn: number
}

/** 解析 `start` 响应（形状守卫；运行时未验证）。 */
export function parseEacDeviceCode(body: unknown): EacDeviceCode | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const b = body as Record<string, unknown>
  if (typeof b.session !== 'string' || typeof b.userCode !== 'string') return undefined
  return {
    session: b.session,
    userCode: b.userCode,
    verificationUri: typeof b.verifyUrl === 'string'
      ? b.verifyUrl
      : 'https://github.com/login/device',
    expiresIn: typeof b.expiresIn === 'number' && b.expiresIn > 0 ? b.expiresIn : 900,
  }
}

export type EacPollStatus = 'pending' | 'ok' | 'expired' | 'denied'

/** 解析 `poll` 响应（形状守卫；运行时未验证）。 */
export function parseEacPoll(body: unknown):
  | { status: 'ok'; token: string; login: string }
  | { status: Exclude<EacPollStatus, 'ok'>; error?: string }
  | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const b = body as Record<string, unknown>
  if (b.status === 'ok') {
    if (typeof b.token !== 'string' || b.token === '') return undefined
    return { status: 'ok', token: b.token, login: typeof b.login === 'string' ? b.login : '' }
  }
  if (b.status === 'pending' || b.status === 'expired') return { status: b.status }
  if (b.status === 'denied') {
    return { status: 'denied', ...typeof b.error === 'string' ? { error: b.error } : {} }
  }
  return undefined
}
