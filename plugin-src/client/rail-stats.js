/**
 * 竖屏渠道列表每行的统计（账号数 + 积分）——纯函数，供行为级单测覆盖。
 *
 * ## 为什么单独成文件
 * 与 provider-toggle.js / credits-format.js 同理：本仓单测环境没有 react，
 * 把「从 account.list / credits.balances 的批量读数算出每渠道一行显示什么」
 * 抽成纯函数，才能用真实断言覆盖边界（读数失败、非数值、缺项），而不是靠
 * 源码正则间接猜。
 *
 * ## 口径
 * - 账号数 = 该渠道 account.list 返回的数组长度；读取失败（非数组）记 0；
 * - 积分 = 该渠道 credits.balances 里每条 balance.total 之和；
 *   ⚠️ 只要有一条读数失败就整体记 null（显示「—」），不显示会误导的部分和
 *   —— 与全局统计带「查不到不显示 0」同一条红线；
 * - balance:false 的渠道没有 credits 读数（creditTargets 里本就不含它），
 *   它的 credits 保持 null（显示「—」而不是 0）。
 */

/**
 * 计算每渠道的竖屏行统计。
 *
 * @param {readonly {id: string}[]} targets 全部真实渠道（去掉 aggregate）
 * @param {readonly unknown[]} lists 与 targets 一一对应的 account.list 结果（账户数组 / 失败值）
 * @param {readonly {id: string}[]} creditTargets 支持积分的渠道（targets 子集）
 * @param {readonly unknown[]} balances 与 creditTargets 一一对应的 credits.balances 结果
 * @returns {Record<string, { accounts: number, credits: number | null }>} id → 行统计
 */
export function buildPerProviderStats(targets, lists, creditTargets, balances) {
  const stats = {}
  const targetList = Array.isArray(targets) ? targets : []
  const listArr = Array.isArray(lists) ? lists : []
  for (let i = 0; i < targetList.length; i += 1) {
    const id = targetList[i]?.id
    if (typeof id !== 'string') continue
    const accounts = Array.isArray(listArr[i]) ? listArr[i].length : 0
    stats[id] = { accounts, credits: null }
  }
  const creditList = Array.isArray(creditTargets) ? creditTargets : []
  const balanceArr = Array.isArray(balances) ? balances : []
  for (let i = 0; i < creditList.length; i += 1) {
    const id = creditList[i]?.id
    if (typeof id !== 'string' || stats[id] === undefined) continue
    const rows = balanceArr[i]
    if (!Array.isArray(rows)) continue // 读取失败 ⇒ 保持 null（「—」）
    let sum = 0
    let any = false
    let failed = false
    for (const row of rows) {
      // ⚠️ balance 为 null / total 非数值 = 该账号读取失败（与全局统计带
      //   `if (!balance) partial` 同口径）⇒ 整体记 null，绝不显示误导的部分和。
      if (!row?.balance) { failed = true; continue }
      const total = row.balance.total
      if (typeof total !== 'number' || !Number.isFinite(total)) { failed = true; continue }
      sum += total
      any = true
    }
    stats[id].credits = (any && !failed) ? sum : null
  }
  return stats
}

/** 把一个数格式化成竖屏行里的紧凑文本（整数/小数带千分位，缺失显示破折号）。 */
export function formatRailStat(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return Number.isInteger(value)
    ? value.toLocaleString('zh-CN')
    : value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
