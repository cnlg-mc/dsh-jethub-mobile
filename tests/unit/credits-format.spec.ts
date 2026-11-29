import { describe, expect, it } from 'vitest'
import {
  formatQuota,
  formatUnits,
  formatQuotaLine,
  formatQuotaDetail,
  QUOTA_UNIT,
} from '../../plugin-src/client/credits-format.js'
import { formatQuotaPercent, quotaPercentValue } from '../../plugin-src/client/quota-format.js'

/**
 * 积分 / 额度显示格式化的**行为级**回归。
 *
 * 覆盖一次真实缺陷：`credits-format.js` 的 `formatQuota` 原先直接
 * `Math.round(value)`，上界溢出显示 `120%`、下界溢出显示 `-5%`，而
 * `quota-format.js` 的 `formatQuotaPercent` 先夹取到 0–100 再取整 ——
 * 同一份上游读数在设置页与用量徽标显示成两个数。
 *
 * ⚠️ 这里全部是**行为断言**（调函数比返回值），不是源码正则：
 * 把夹取删掉、改成单边夹取、或让两处口径再次分叉，下面都会变红。
 */
describe('formatQuota（额度百分比：夹取 0–100 后取整）', () => {
  it('常规读数四舍五入，与历史口径一致', () => {
    expect(formatQuota(94.5)).toBe('95%')
    expect(formatQuota(0)).toBe('0%')
    expect(formatQuota(100)).toBe('100%')
    expect(formatQuota(7.4)).toBe('7%')
    expect(formatQuota(7.5)).toBe('8%')
  })

  it('★ 上界封顶：>100 的读数显示 100%，绝不显示 120%', () => {
    expect(formatQuota(120)).toBe('100%')
    expect(formatQuota(100.4)).toBe('100%')
    expect(formatQuota(1000)).toBe('100%')
    expect(formatQuota(120)).not.toBe('120%')
  })

  it('★ 下界封底：<0 的读数显示 0%，绝不显示负数', () => {
    expect(formatQuota(-5)).toBe('0%')
    expect(formatQuota(-0.4)).toBe('0%')
    expect(formatQuota(-100)).toBe('0%')
    expect(formatQuota(-5)).not.toBe('-5%')
  })

  it('★ 与设置页 formatQuotaPercent 对任意读数逐字同口径', () => {
    const samples = [-1000, -5, -0.4, 0, 0.5, 7.4, 7.5, 94.5, 99.6, 100, 100.4, 120, 1000]
    for (const value of samples) {
      expect(formatQuota(value), `读数 ${value} 两处显示必须一致`).toBe(formatQuotaPercent(value))
    }
  })

  it('夹取直接复用 quotaPercentValue（口径只有一份）', () => {
    const samples = [-5, 0, 94.5, 100, 120]
    for (const value of samples) {
      expect(formatQuota(value)).toBe(`${Math.round(quotaPercentValue(value))}%`)
    }
  })

  it('非数值 / 非有限数降级为 null（语义不变）', () => {
    expect(formatQuota(NaN)).toBe(null)
    expect(formatQuota(Infinity)).toBe(null)
    expect(formatQuota(-Infinity)).toBe(null)
    expect(formatQuota(undefined as unknown as number)).toBe(null)
    expect(formatQuota('95' as unknown as number)).toBe(null)
  })
})

describe('额度单位格式化（formatUnits / 逐窗口文案）的夹取传导', () => {
  it('formatUnits 走 % 单位时同样夹取', () => {
    expect(formatUnits(120, QUOTA_UNIT)).toBe('100%')
    expect(formatUnits(-5, QUOTA_UNIT)).toBe('0%')
    expect(formatUnits(94.5, QUOTA_UNIT)).toBe('95%')
  })

  it('formatQuotaLine 的每个窗口都夹取', () => {
    const packages = [
      { name: '溢出窗口', remaining: 120 },
      { name: '负值窗口', remaining: -3 },
      { name: '正常窗口', remaining: 88 },
    ]
    expect(formatQuotaLine(packages, QUOTA_UNIT)).toBe(
      '溢出窗口 100% · 负值窗口 0% · 正常窗口 88%',
    )
  })

  it('formatQuotaDetail 的剩余百分比同样夹取', () => {
    const packages = [
      { name: '溢出窗口', remaining: 145, cycleEndTime: '' },
      { name: '负值窗口', remaining: -8, cycleEndTime: '' },
    ]
    expect(formatQuotaDetail(packages)).toBe(
      '溢出窗口：剩余 100%\n负值窗口：剩余 0%',
    )
  })
})
