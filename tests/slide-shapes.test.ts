import { describe, expect, it } from 'vitest'
import { arcTo, builtinGuides, guideValue, presetPaths } from '../src/renderer/src/lib/slide-shapes'
import { css, hex, modify } from '../src/renderer/src/lib/slide-xml'
import { axisTicks } from '../src/renderer/src/lib/slide-chart'
import { autoNumber } from '../src/renderer/src/lib/slide-layout'

describe('PowerPoint shapes', () => {
  it('draws known shapes in their box, and a rectangle for unknown ones', () => {
    expect(presetPaths('diamond', 100, 50)[0].d).toBe('M50 0L100 25L50 50L0 25Z')
    expect(presetPaths('noSuchShape', 10, 20)[0].d).toBe('M0 0L10 0L10 20L0 20Z')
    expect(presetPaths('line', 10, 20)).toEqual([{ d: 'M0 0L10 20', fill: false }])
  })
  it('uses the adjustments of the shape', () => {
    expect(presetPaths('rightArrow', 100, 40, { adj1: 100000, adj2: 50000 })[0].d).toBe('M0 0L80 0L80 0L100 20L80 40L80 40L0 40Z')
  })
  it('never writes NaN, for every shape it knows, also flat ones', () => {
    const names = ['ellipse', 'roundRect', 'round2SameRect', 'triangle', 'hexagon', 'plus', 'chevron', 'leftRightArrow', 'upArrow', 'star5', 'star8', 'sun', 'donut', 'bevel', 'cube', 'can', 'heart', 'teardrop', 'cloud', 'cloudCallout', 'wedgeRectCallout', 'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'flowChartDocument', 'arc', 'pie', 'chord', 'blockArc', 'leftBracket', 'bracePair', 'bentConnector3', 'curvedConnector3']
    for (const name of names) for (const [w, h] of [[120, 60], [80, 1]]) for (const p of presetPaths(name, w, h)) expect(p.d, name).not.toMatch(/NaN|Infinity|undefined/)
  })
  it('arcs end where their angles say', () => {
    const a = arcTo(10, 5, 5, 5, 0, 90)
    expect([a.x, a.y].map(Math.round)).toEqual([5, 10])
  })
  it('computes the formulas of free-form shapes', () => {
    const v = { ...builtinGuides(200, 100), x1: 30 }
    expect(guideValue('*/ w 1 4', v)).toBe(50)
    expect(guideValue('+- hc x1 10', v)).toBe(120)
    expect(guideValue('pin 0 x1 20', v)).toBe(20)
  })
})

describe('PowerPoint colours, numbering and axes', () => {
  it('applies the changes of a theme colour', () => {
    expect(css(modify(hex('4472C4')!, 'alpha', 50000))).toBe('rgba(68,114,196,0.5)')
    expect(css(modify(hex('808080')!, 'lumMod', 50000))).toBe('rgb(64,64,64)')
    expect(css(modify(hex('000000')!, 'tint', 0))).toBe('rgb(255,255,255)')
  })
  it('numbers lists', () => {
    expect(autoNumber('arabicPeriod', 3)).toBe('3.')
    expect(autoNumber('alphaLcParenR', 28)).toBe('ab)')
    expect(autoNumber('romanUcPeriod', 14)).toBe('XIV.')
  })
  it('picks round steps for an axis', () => {
    expect(axisTicks(0, 4.5)).toEqual([0, 1, 2, 3, 4, 5])
    expect(axisTicks(0, 0)).toHaveLength(6)
  })
})
