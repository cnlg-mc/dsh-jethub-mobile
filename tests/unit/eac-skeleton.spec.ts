/**
 * EAC 渠道骨架的**行为级**单测（不是源码正则）。
 *
 * ⚠️ **运行时未验证**：没有真实 EAC 上游凭据 / 中继，本组用例只验证
 * 结构完整性与纯函数正确性，不证明能真机工作。
 *
 * 覆盖：
 * 1. registry 条目存在且字段诚实（channel:false / credits 全关）；
 * 2. 八处接线里**在我文件范围内**能落地的几处（registry / store 前缀 /
 *    adapter 可构造）；其余以「父 agent 待补清单」在交付说明里列出，不在本文件断言；
 * 3. 纯函数判定正确（过期归一化 / 错误分类 / 目录解析 / device-code 形状 /
 *    凭据解析 / 打码）。
 */

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PROVIDER_REGISTRY, descriptorOf } from '../../src/provider-registry.js'
import {
  EAC,
  EAC_FALLBACK_MODELS,
  classifyEacError,
  eacReadableDetail,
  isKnownEacModel,
} from '../../src/eac-product.js'
import {
  eacCredentialExpiresAtMs,
  eacHeaders,
  eacModelsUrl,
  eacChatUrl,
  eacDeviceStartUrl,
  eacDevicePollUrl,
  eacIdentityOf,
  isEacExpired,
  isEacRefreshable,
  normalizeEacModelId,
  parseEacCredential,
  parseEacDeviceCode,
  parseEacPoll,
} from '../../src/eac.js'
import { eacBalanceUnavailable, EAC_CHECKIN_UNAVAILABLE, maskEacToken } from '../../src/eac-credits.js'
import { EacAdapter, clearEacCatalogCache, parseEacCatalog } from '../../src/eac-llm.js'
import { EacAuth } from '../../src/eac-auth.js'

const REPO = fileURLToPath(new URL('../..', import.meta.url))

describe('EAC registry 条目（纯数据）', () => {
  it('registry 里有 eac 条目，字段诚实', () => {
    const d = descriptorOf('eac')
    expect(d, 'registry 里应有 eac 条目').toBeDefined()
    expect(d!.id).toBe('eac')
    expect(d!.id).toMatch(/^[a-z]+$/)
    expect(d!.label.length).toBeGreaterThan(0)
    expect(d!.logoClass.length).toBeGreaterThan(0)
    // 骨架阶段：无真实上游凭据 ⇒ 通道关闭、能力全关（诚实标记）
    expect(d!.channel).toBe(false)
    expect(d!.credits).toEqual({ balance: false, dailyCheckin: false })
  })

  it('registry 的 eac 条目是唯一的一条', () => {
    expect(PROVIDER_REGISTRY.filter((d) => d.id === 'eac')).toHaveLength(1)
  })

  it('八处接线（我范围内）：store 恢复表前缀表含 EAC', () => {
    const src = readFileSync(REPO + 'src/jet-hub-store.ts', 'utf8')
    expect(src).toMatch(/\['EAC',\s*'eac'\]/)
  })
})

describe('EAC 适配器可构造（运行时未验证，只验结构）', () => {
  it('new EacAdapter 不需要真实凭据即可构造', () => {
    const adapter = new EacAdapter({
      slots: async () => [],
    })
    expect(adapter).toBeInstanceOf(EacAdapter)
    expect(adapter.providerInfo('eac')).toEqual({ id: 'eac', name: EAC.displayName })
  })

  it('listModels 在无账号时返回兜底目录（非空，避免误显示已关闭）', async () => {
    clearEacCatalogCache()
    const adapter = new EacAdapter({ slots: async () => [] })
    const models = await adapter.listModels('eac')
    expect(models.length).toBeGreaterThan(0)
    expect(models.map((m) => m.id)).toContain(EAC_FALLBACK_MODELS[0]!.id)
  })

  it('EacAuth 服务名由 product.id 派生为 eacAuth（构造无需网络）', async () => {
    const { Context } = await import('@deepseek-ai/cordis')
    const ctx = new Context()
    const auth = new EacAuth(ctx as never)
    expect(auth.product.id).toBe('eac')
    expect(auth.credentialRefName).toBe(EAC.defaultCredentialRef)
  })
})

describe('EAC 纯函数判定', () => {
  it('过期归一化：秒 → 毫秒，毫秒原样，非法/缺失 → undefined', () => {
    expect(eacCredentialExpiresAtMs({ access_token: 'x', expires_at: 1_700_000_000 })).toBe(1_700_000_000_000)
    expect(eacCredentialExpiresAtMs({ access_token: 'x', expires_at: 1_700_000_000_000 })).toBe(1_700_000_000_000)
    expect(eacCredentialExpiresAtMs({ access_token: 'x', expires_at: '0' })).toBeUndefined()
    expect(eacCredentialExpiresAtMs({ access_token: 'x' })).toBeUndefined()
  })

  it('isEacExpired：读不到过期时间判未过期；过去时刻判过期', () => {
    expect(isEacExpired({ access_token: 'x' })).toBe(false)
    expect(isEacExpired({ access_token: 'x', expires_at: Date.now() - 1000 })).toBe(true)
    expect(isEacExpired({ access_token: 'x', expires_at: Date.now() + 60_000 })).toBe(false)
  })

  it('isEacRefreshable 恒 false（无 refresh 端点，诚实标记）', () => {
    expect(isEacRefreshable({ access_token: 'x' })).toBe(false)
  })

  it('错误分类：上下文/认证/限流/额度/传输/形状优先级正确', () => {
    expect(classifyEacError(400, 'maximum context length exceeded').kind).toBe('context_window')
    expect(classifyEacError(401, 'insufficient quota but auth first').kind).toBe('auth')
    expect(classifyEacError(429, 'rate limit').kind).toBe('rate_limit')
    expect(classifyEacError(402, 'insufficient balance').kind).toBe('quota')
    expect(classifyEacError(0, 'fetch failed').kind).toBe('transport')
    expect(classifyEacError(400, 'bad request').kind).toBe('invalid_request')
    expect(classifyEacError(500, 'oops').kind).toBe('server')
  })

  it('eacReadableDetail 不裸抛整坨 JSON', () => {
    expect(eacReadableDetail('')).toBe('（上游未返回错误详情）')
    expect(eacReadableDetail('{"error":{"message":"bad token"}}')).toBe('bad token')
    expect(eacReadableDetail('{"message":"quota","msg":"x"}')).toBe('quota x')
  })

  it('目录解析：data 数组、context_length 优先、兜底名/窗口', () => {
    const parsed = parseEacCatalog({
      data: [
        { id: 'eac/auto', context_length: 999_000 },
        { id: 'new-model', name: 'New' },
        { id: '' },
        'garbage',
      ],
    })
    expect(parsed).toHaveLength(2)
    expect(parsed[0]!.contextWindow).toBe(999_000)
    expect(parsed[1]!.name).toBe('New')
    expect(parseEacCatalog({})).toEqual([])
  })

  it('isKnownEacModel 只认兜底表里的 id', () => {
    expect(isKnownEacModel(EAC_FALLBACK_MODELS[0]!.id)).toBe(true)
    expect(isKnownEacModel('not-in-table')).toBe(false)
  })

  it('请求头：direct 带 bearer，worker 不露明文，有 user_token 附 x-ofm-user', () => {
    const direct = eacHeaders({ access_token: 'sk-abc', mode: 'direct' })
    expect(direct.authorization).toBe('Bearer sk-abc')
    expect(direct['x-ofm-user']).toBeUndefined()
    const worker = eacHeaders({ access_token: 'sk-abc', mode: 'worker', user_token: 'gh-token' })
    expect(worker.authorization).toBeUndefined()
    expect(worker['x-eac-mode']).toBe('worker')
    expect(worker['x-ofm-user']).toBe('gh-token')
  })

  it('端点拼接：都带 /v1 前缀与各自路径', () => {
    expect(eacChatUrl()).toBe(`${EAC.baseUrl}${EAC.chatPath}`)
    expect(eacModelsUrl()).toBe(`${EAC.baseUrl}${EAC.modelsPath}`)
    expect(eacDeviceStartUrl()).toBe(`${EAC.baseUrl}${EAC.deviceStartPath}`)
    expect(eacDevicePollUrl()).toBe(`${EAC.baseUrl}${EAC.devicePollPath}`)
  })

  it('normalizeEacModelId 只 trim，不剥前缀/不改大小写', () => {
    expect(normalizeEacModelId('  EAC/Auto  ')).toBe('EAC/Auto')
  })

  it('eacIdentityOf 取 access_token', () => {
    expect(eacIdentityOf({ access_token: 'sk-xyz' })).toBe('sk-xyz')
    expect(eacIdentityOf(undefined)).toBe('')
  })

  it('parseEacCredential 只收合法 access_token 的 JSON', () => {
    expect(parseEacCredential('{"access_token":"sk-1"}')?.access_token).toBe('sk-1')
    expect(parseEacCredential('{"access_token":""}')).toBeUndefined()
    expect(parseEacCredential('not json')).toBeUndefined()
  })

  it('device-code 形状守卫：start / poll', () => {
    const code = parseEacDeviceCode({ session: 's1', userCode: 'ABCD', verifyUrl: 'https://x' })
    expect(code).toEqual({ session: 's1', userCode: 'ABCD', verificationUri: 'https://x', expiresIn: 900 })
    expect(parseEacDeviceCode({ session: 's1' })).toBeUndefined()
    expect(parseEacDeviceCode({ session: 's', userCode: 'u' })!.verificationUri).toBe('https://github.com/login/device')

    expect(parseEacPoll({ status: 'ok', token: 't', login: 'u' })).toEqual({ status: 'ok', token: 't', login: 'u' })
    expect(parseEacPoll({ status: 'pending' })).toEqual({ status: 'pending' })
    expect(parseEacPoll({ status: 'denied', error: 'no' })).toEqual({ status: 'denied', error: 'no' })
    expect(parseEacPoll({ status: 'ok' })).toBeUndefined()
    expect(parseEacPoll({ status: 'weird' })).toBeUndefined()
  })

  it('积分能力：EAC 无余额/签到，打码不回显明文', () => {
    expect(eacBalanceUnavailable()).toBeNull()
    expect(EAC_CHECKIN_UNAVAILABLE).toContain('没有')
    expect(maskEacToken({ access_token: 'sk-12345678' })).toBe('sk-1…5678')
    expect(maskEacToken({ access_token: 'short' })).toBe('')
  })
})
