import { describe, expect, it } from 'vitest'
import { buildPerProviderStats, formatRailStat } from '../../plugin-src/client/rail-stats.js'

const T = (...ids: string[]) => ids.map((id) => ({ id }))

describe('buildPerProviderStats（竖屏渠道行的账号数 + 积分，行为级）', () => {
  it('按 targets 一一对应算出每渠道账号数；读取失败记 0', () => {
    const stats = buildPerProviderStats(
      T('codearts', 'buddy', 'qoder'),
      [[{ id: 'a1' }, { id: 'a2' }], null, [{ id: 'q1' }]],
      [],
      [],
    )
    expect(stats.codearts.accounts).toBe(2)
    expect(stats.buddy.accounts).toBe(0) // 读取失败
    expect(stats.qoder.accounts).toBe(1)
  })

  it('积分按 balance.total 求和；支持小数的渠道', () => {
    const stats = buildPerProviderStats(
      T('buddy'),
      [[]],
      T('buddy'),
      [[{ balance: { total: 100.5 } }, { balance: { total: 200 } }]],
    )
    expect(stats.buddy.credits).toBe(300.5)
  })

  it('任一条读数失败（非数值）⇒ 整体记 null，不显示误导的部分和', () => {
    const stats = buildPerProviderStats(
      T('buddy'),
      [[]],
      T('buddy'),
      [[{ balance: { total: 100 } }, { balance: null }]],
    )
    expect(stats.buddy.credits).toBeNull()
  })

  it('credits.balances 整体失败（非数组）⇒ 保持 null', () => {
    const stats = buildPerProviderStats(T('buddy'), [[]], T('buddy'), [null])
    expect(stats.buddy.credits).toBeNull()
  })

  it('不支持积分的渠道（不在 creditTargets）⇒ credits 为 null，不是 0', () => {
    const stats = buildPerProviderStats(T('qiniu'), [[]], [], [])
    expect(stats.qiniu.credits).toBeNull()
  })

  it('空/异常入参不抛', () => {
    expect(buildPerProviderStats(null as never, null as never, null as never, null as never)).toEqual({})
    expect(buildPerProviderStats([null as never], [], [], [])).toEqual({})
  })
})

describe('formatRailStat（竖屏行紧凑数字）', () => {
  it('整数带千分位、小数保留两位', () => {
    expect(formatRailStat(1234)).toBe('1,234')
    expect(formatRailStat(1234.5)).toBe('1,234.50')
  })
  it('缺失/非法值显示破折号', () => {
    expect(formatRailStat(null as never)).toBe('—')
    expect(formatRailStat(NaN)).toBe('—')
    expect(formatRailStat(Infinity)).toBe('—')
  })
})
