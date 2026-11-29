/**
 * `checkin-panel-logic.js` 的**行为级**回归：倒计时文案的分钟进位边界。
 *
 * 背景：`formatNextRunAt` 旧写法把 hours 用 `floor`、mins 用 `round` 分开算，
 * 当剩余时间落在「整点/整小时前不到 30 秒」的舍入带里时，分钟位会进位到
 * 60 而小时位不跟着进位 ⇒ 渲染出 `60 分后` / `1 小时 60 分后` 这种读不懂的
 * 文案，而且它恰好发生在宿主整点前后几秒（最常见的时刻）。
 *
 * 现有 `auto-checkin-panel.spec.ts` 只覆盖了整点/整分，漏掉了这个边界；
 * 本文件专锁「先按总分钟四舍五入、再拆小时/分」的不变式。
 */
import { describe, expect, it } from 'vitest'
import { formatNextRunAt } from '../../plugin-src/client/checkin-panel-logic.js'

/** 2026-11-29 12:00（本地时区），注入 nowMs 让用例完全确定。 */
const NOON = new Date(2026, 10, 29, 12, 0, 0).getTime()

describe('formatNextRunAt：倒计时分钟进位不变量', () => {
  it('59 分 59 秒 ⇒ 「1 小时 0 分后」，绝不出现「60 分后」', () => {
    const text = formatNextRunAt(NOON + 3_599_000, NOON)
    expect(text).toBe('今天 12:59（1 小时 0 分后）')
    expect(text).not.toContain('60 分')
  })

  it('1 小时 59 分 59 秒 ⇒ 「2 小时 0 分后」，绝不出现「1 小时 60 分后」', () => {
    const text = formatNextRunAt(NOON + 7_199_000, NOON)
    expect(text).toBe('今天 13:59（2 小时 0 分后）')
    expect(text).not.toContain('60 分')
  })

  it('舍入带下沿（59 分 31 秒）仍进到 1 小时，不产生 60 分', () => {
    // 59m31s = 3571000ms → round(59.5167)=60 → 1 小时 0 分
    expect(formatNextRunAt(NOON + 3_571_000, NOON)).toBe('今天 12:59（1 小时 0 分后）')
  })

  it('舍入带另一侧（59 分 29 秒）保持 59 分，不虚增小时', () => {
    // 59m29s = 3569000ms → round(59.4833)=59 → 59 分后
    expect(formatNextRunAt(NOON + 3_569_000, NOON)).toBe('今天 12:59（59 分后）')
  })

  it('整点附近多种秒值：文案里分钟数恒在 0..59，且无「小时 60」', () => {
    for (const seconds of [1, 15, 29, 30, 31, 45, 58, 59]) {
      const text = formatNextRunAt(NOON + 3_600_000 - seconds * 1000, NOON)
      expect(text).not.toContain('60 分')
      // 形如「N 分后」或「H 小时 M 分后」
      const m = text.match(/（(?:(\d+) 小时 )?(\d+) 分后）/)
      expect(m, text).not.toBeNull()
      expect(Number(m![2])).toBeLessThan(60)
    }
  })

  it('已到点 / 毫秒抖动仍走「马上执行」，不受进位改动影响', () => {
    expect(formatNextRunAt(NOON, NOON)).toBe('马上执行（有时段待补）')
    expect(formatNextRunAt(NOON + 500, NOON)).toBe('马上执行（有时段待补）')
  })

  it('整点/整分常规值语义保持不变', () => {
    expect(formatNextRunAt(NOON + 9 * 3_600_000, NOON)).toBe('今天 21:00（9 小时 0 分后）')
    expect(formatNextRunAt(NOON + 25 * 60_000, NOON)).toBe('今天 12:25（25 分后）')
  })
})
