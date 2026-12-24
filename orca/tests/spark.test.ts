import { assert, test } from 'orca/testing'

import { chart, pointAt, scaleOver, spark } from '../src/spark'
import type { Curve, Point } from '../src/spark'

const curve = (points: Point[], over: Partial<Curve> = {}): Curve => ({ label: 'CPU', points, max: 100, color: 'red', ends: ['10 min ago', 'Now'], say: v => `${v}%`, ...over })
const lines = (svg: string) => [...svg.matchAll(/ d="(M[^"]*)"/g)].map(m => m[1]!)

test('draws no small curve under two values', () => {
  assert.equal(spark([[0, 4]], 'red'), '')
  assert.equal(spark([[0, null], [0.5, 4], [1, null]], 'red'), '')
  assert.ok(spark([[0, 4], [1, 4]], 'red').includes('<path'))
})

test('breaks the line where a reading is missing, and keeps the last one of many', () => {
  assert.equal(lines(spark([[0, 1], [0.2, 2], [0.4, null], [0.6, 3], [1, 4]], 'red'))[0]!.match(/M/g)?.length, 2)
  const many = lines(spark(Array.from({ length: 500 }, (_, i): Point => [i / 499, i]), 'red'))[0]!
  assert.ok(many.split(/[ML]/).length <= 50)
  assert.ok(/L100\.0,[\d.]+$/.test(many))
})

test('goes on, dashed, from the last point', () => {
  assert.ok(chart('x', curve([[0, 0], [0.5, 40]], { ahead: [1, 80] })).includes('stroke-dasharray="3 4" d="M50.0,60.0L100.0,20.0"'))
  assert.ok(!chart('x', curve([])).includes('NaN'))
})

test('finds the known point closest to the pointer', () => {
  const c = curve([[0, 10], [0.5, null], [1, 150]])
  assert.deepEqual(pointAt(c, 0.45), { x: 0, y: 0.9, text: '10%' })
  // A value over the scale stays on its top, and says its own number.
  assert.deepEqual(pointAt(c, 0.6), { x: 1, y: 0, text: '150%' })
  assert.equal(pointAt(curve([]), 0.5), null)
})

test('tops a scale with a round number', () => {
  assert.deepEqual([0, 14, 45, 300].map(scaleOver), [1, 20, 60, 400])
})
