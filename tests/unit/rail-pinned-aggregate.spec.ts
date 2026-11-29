import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PINNED_PROVIDER_IDS,
  buildRailSections,
  filterProvidersByQuery,
  groupProviders,
  isPinnedProvider,
  splitPinnedProviders,
} from '../../plugin-src/client/provider-toggle.js'
import { PROVIDER_REGISTRY } from '../../src/provider-registry.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const hub = readFileSync(resolve(HERE, '../../plugin-src/client/jet-hub.js'), 'utf8').replace(/\r\n/g, '\n')
const styles = readFileSync(resolve(HERE, '../../plugin-src/client/jet-hub-styles.js'), 'utf8').replace(/\r\n/g, '\n')
const css = styles.replace(/\/\*[\s\S]*?\*\//g, '')

const P = (id: string) => ({ id })

describe('buildRailSections（左侧导航的分区，行为级）', () => {
  // ⚠️ 这一格挡的是「源码断言可绕」：`renderRail` 是闭包、只能靠正则验证，
  // 而 `const { pinned } = splitPinnedProviders(PROVIDERS); const channels = PROVIDERS;`
  // 这种写法能让三条源码断言全绿（实测 9 条绿）、聚合却回到了渠道组里。
  // 把「拆分 + 分组」抽成纯函数后，这里传**真的 PROVIDERS** 进来断言。
  it('聚合不在任何一组里（已打开 / 已关闭都不得出现它），其余渠道一个不少', () => {
    const sections = buildRailSections(PROVIDER_REGISTRY, {})
    expect(sections.pinned.map((p) => p.id)).toEqual(['aggregate'])
    const groupIds = [...sections.open, ...sections.closed].map((p) => p.id)
    expect(groupIds).not.toContain('aggregate')
    expect(groupIds).toHaveLength(PROVIDER_REGISTRY.length - 1)
  })

  it('状态缺失（statuses === null）时只把普通渠道交给列表', () => {
    const sections = buildRailSections(PROVIDER_REGISTRY, null)
    expect(sections.pinned.map((p) => p.id)).toEqual(['aggregate'])
    expect(sections.channels.map((p) => p.id)).not.toContain('aggregate')
    expect(sections.open).toEqual([])
    expect(sections.closed).toEqual([])
  })
})

describe('splitPinnedProviders（纯逻辑）', () => {
  it('聚合被拆到置顶块，其余保持原顺序', () => {
    const list = [P('codearts'), P('buddy'), P('aggregate'), P('qoder')]
    const { pinned, channels } = splitPinnedProviders(list)
    expect(pinned.map((p) => p.id)).toEqual(['aggregate'])
    expect(channels.map((p) => p.id)).toEqual(['codearts', 'buddy', 'qoder'])
  })

  it('分组与计数只作用于普通渠道（不再把聚合算成一个渠道）', () => {
    const { channels } = splitPinnedProviders([P('codearts'), P('aggregate'), P('trae')])
    const { open, closed } = groupProviders(channels, { trae: { closed: true } })
    expect(open.map((p) => p.id)).toEqual(['codearts'])
    expect(closed.map((p) => p.id)).toEqual(['trae'])
  })

  it('入参异常时不抛', () => {
    expect(splitPinnedProviders(null as never)).toEqual({ pinned: [], channels: [] })
    expect(splitPinnedProviders([null, P('aggregate')] as never).pinned).toHaveLength(1)
  })

  it('置顶清单里的 id 都真实存在，且都不是普通渠道（channel: false）', () => {
    for (const id of PINNED_PROVIDER_IDS) {
      const descriptor = PROVIDER_REGISTRY.find((d) => d.id === id)
      expect(descriptor, `${id} 必须在注册表里`).toBeDefined()
      expect(descriptor?.channel, `${id} 必须登记为 channel: false`).toBe(false)
    }
    expect(isPinnedProvider('aggregate')).toBe(true)
    expect(isPinnedProvider('codearts')).toBe(false)
  })
})

describe('filterProvidersByQuery（侧栏渠道搜索，行为级）', () => {
  const list = [
    { id: 'minimax', label: 'MiniMax Code (中国版)' },
    { id: 'minimaxintl', label: 'MiniMax Code (国际版)' },
    { id: 'zcode', label: 'ZCode (智谱)' },
    { id: 'qoder', label: 'Qoder' },
  ]

  it('空 query / 非字符串 query 返回原列表（数组身份不变）', () => {
    expect(filterProvidersByQuery(list, '')).toBe(list)
    expect(filterProvidersByQuery(list, '   ')).toBe(list)
    expect(filterProvidersByQuery(list, null as never)).toBe(list)
  })

  it('按 id 子串匹配，大小写不敏感', () => {
    expect(filterProvidersByQuery(list, 'minimax').map((p) => p.id)).toEqual(['minimax', 'minimaxintl'])
    expect(filterProvidersByQuery(list, 'MINIMAX').map((p) => p.id)).toEqual(['minimax', 'minimaxintl'])
  })

  it('按展示名匹配（含中文），且首尾空白被裁掉', () => {
    expect(filterProvidersByQuery(list, '智谱').map((p) => p.id)).toEqual(['zcode'])
    expect(filterProvidersByQuery(list, '  国际版  ').map((p) => p.id)).toEqual(['minimaxintl'])
  })

  it('无命中返回空数组，不抛异常', () => {
    expect(filterProvidersByQuery(list, '不存在')).toEqual([])
    expect(filterProvidersByQuery(null as never, 'x')).toEqual([])
  })

  it('渲染接线：过滤在行级（renderProviderRow），搜索框受控于 providerQuery', () => {
    const row = hub
      .slice(hub.indexOf('const renderProviderRow = (p) =>'))
    // ⚠️ 过滤必须在 renderProviderRow 里（不是 renderRail）：后者那几行的字面形态
    //    被本文件与 provider-toggle.spec.ts 的源码级守卫锁死。
    expect(row).toContain('filterProvidersByQuery(')
    // 源码级辅助断言：state 存在、搜索框 input onChange 写回它
    expect(hub).toContain('setProviderQuery(e.target.value)')
    expect(hub).toContain('dim-jh-railSearchInput')
  })

  it('接线守卫未被破坏：buildRailSections / sortOpen 仍用字面形态', () => {
    expect(hub).toContain('buildRailSections(PROVIDERS, providerStatuses)')
    expect(hub).toMatch(/sortOpenProvidersByOrder\(\s*sections\.open,\s*providerOrder/)
  })
})

describe('左侧导航接线（源码级）', () => {
  const start = hub.indexOf('const renderRail = () =>')
  // ⚠️ 先剥注释再断言：函数体里用注释写了「不要这样写」的**反例**（含
  // `splitPinnedProviders(PROVIDERS)` 等字样），不剥注释会让 `not.toContain`
  // 反而红。注释不是接线。
  const rail = hub
    .slice(start, hub.indexOf('};', start))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

  it('renderRail 的分区来自 buildRailSections（拆分 + 分组都在纯函数里）', () => {
    expect(rail).toContain('buildRailSections(PROVIDERS, providerStatuses)')
    // ⚠️ 拆分/分组**不得**写回这个闭包：闭包没有导出、只能靠源码正则验证，
    // 而实测有两种写法（`const { pinned } = splitPinnedProviders(PROVIDERS); const channels = PROVIDERS;`
    // 与把 `groupProviders(channels, …)` 换成别名）能让「拆出置顶块」「分组只吃普通渠道」
    // 这三条断言**全绿**、聚合却回到渠道组里。行为级守卫见上面的 `buildRailSections` describe。
    expect(rail).not.toContain('splitPinnedProviders(PROVIDERS)')
    expect(rail).not.toContain('groupProviders(')
  })

  it('置顶块排在两个分组之前；状态未读到时也排在最前', () => {
    expect(rail).toMatch(/return \[\s*pinnedBlock,/)
    expect(rail).toContain('return [pinnedBlock, ...sections.channels.map(')
  })

  it('置顶行带强调类名与副标题，且仍是 role=tab 的按钮（导航语义不变）', () => {
    const rowStart = hub.indexOf('const renderProviderRow = (p) => {')
    const row = hub.slice(rowStart, start)
    expect(row).toContain("'dim-jh-provider dim-jh-provider--pinned'")
    expect(row).toContain("'data-pinned': pinned ? 'true' : undefined")
    expect(row).toContain('dim-jh-providerSub')
    expect(row).toContain("role: 'tab'")
  })
})

describe('样式', () => {
  it('宽屏：置顶块与强调样式都有规则', () => {
    expect(css).toMatch(/\.dim-jh-railPinned \{[^}]*border-bottom:/)
    expect(css).toMatch(/\.dim-jh-provider--pinned \{[^}]*var\(--dsw-alias-brand-primary, #1677ff\)/)
    expect(css).toMatch(/\.dim-jh-providerSub \{[^}]*text-overflow: ellipsis/)
  })

  it('竖屏：置顶块纵向平铺、副标题收起（2026-11-29 竖屏改纵向列表后）', () => {
    // css 已剥注释，剥后 @media 与 .dim-jh-layout 之间可能留空行 ⇒ 用正则定位
    // 含 .dim-jh-layout 的那个 media（第一个 720px media 是 globalStats，不是主布局）。
    const layoutAt = css.search(/@media \(max-width: 720px\) \{[\s\S]{0,40}\.dim-jh-layout/)
    expect(layoutAt, '找不到含 .dim-jh-layout 的竖屏 media').toBeGreaterThan(-1)
    const block = css.slice(layoutAt)
    // 用竖屏段内第一条弹窗规则作为「主布局段」结束锚点。
    const narrow = block.slice(0, block.indexOf('.dim-jh-modalOverlay {'))
    // 竖屏渠道列表改成纵向可折叠列表（不再是旧横向标签条），置顶块恢复 grid 平铺。
    expect(narrow).toMatch(/\.dim-jh-railPinned \{ display: grid; gap: 6px; \}/)
    expect(narrow).toMatch(/\.dim-jh-providerSub \{ display: none; \}/)
    // 展开把手存在且两种状态有不同宽度（收起 44px / 展开 200px）。
    expect(narrow).toMatch(/\.dim-jh-railExpand \{[^}]*\}/)
    expect(narrow).toMatch(/\.dim-jh-rail\[data-expanded="true"\] \{[^}]*width: 200px/)
  })
})
