import { expect, test } from "vitest"
import { createAxis, pixelsToUnits, unitsToPixels, visibleAxisRange, zoomAxis } from "./axis"
import { createScale, pixelsToSeconds, secondsToPixels, visibleRange, zoomScale } from "./scale"
import {
	createAxis as createAxisFromBarrel,
	pixelsToUnits as pixelsToUnitsFromBarrel,
	unitsToPixels as unitsToPixelsFromBarrel,
	visibleAxisRange as visibleAxisRangeFromBarrel,
	zoomAxis as zoomAxisFromBarrel
} from "./index"
import type { Axis, AxisRange } from "./index"

test("an axis builds with a default origin of zero", () => {
	expect(createAxis(4)).toEqual({ pixelsPerUnit: 4, origin: 0 })
	expect(createAxis(4, 10)).toEqual({ pixelsPerUnit: 4, origin: 10 })
})

test("an axis rejects a bad density or a bad origin", () => {
	expect(() => createAxis(0)).toThrow(RangeError)
	expect(() => createAxis(-4)).toThrow(RangeError)
	expect(() => createAxis(Number.NaN)).toThrow(RangeError)
	expect(() => createAxis(Number.POSITIVE_INFINITY)).toThrow(RangeError)
	expect(() => createAxis(4, Number.NaN)).toThrow(RangeError)
	expect(() => createAxis(4, Number.POSITIVE_INFINITY)).toThrow(RangeError)
})

test("position 13 maps to 12 pixels at density 4 and origin 10", () => {
	const axis = createAxis(4, 10)
	expect(unitsToPixels(13, axis)).toBe(12)
	expect(pixelsToUnits(12, axis)).toBe(13)
})

test("a 2 by zoom about a unit keeps that unit on its pixel", () => {
	const axis = createAxis(4, 10)
	const zoomed = zoomAxis(axis, 2, 13)
	expect(zoomed).toEqual({ pixelsPerUnit: 8, origin: 11.5 })
	expect(unitsToPixels(13, zoomed)).toBe(12)
	expect(unitsToPixels(13, zoomed)).toBe(unitsToPixels(13, axis))
})

test("units and pixels round trip over deterministic cases", () => {
	for (const pixelsPerUnit of [0.5, 2.5, 4, 100]) {
		for (const origin of [-10, 0, 10]) {
			const axis = createAxis(pixelsPerUnit, origin)
			for (const units of [-30, 0, 7.25, 13]) {
				expect(pixelsToUnits(unitsToPixels(units, axis), axis)).toBeCloseTo(units, 9)
			}
		}
	}
})

test("negative origins and fractional densities map without clamping or rounding", () => {
	expect(unitsToPixels(-13, createAxis(4, -10))).toBe(-12)
	expect(pixelsToUnits(-12, createAxis(4, -10))).toBe(-13)
	expect(unitsToPixels(4.5, createAxis(2.5, 1.5))).toBe(7.5)
	expect(unitsToPixels(13.25, createAxis(4, 10))).toBe(13)
	expect(pixelsToUnits(6, createAxis(4, 10))).toBe(11.5)
})

test("the visible range spans the viewport from the origin in caller units", () => {
	expect(visibleAxisRange(createAxis(4, 10), 20)).toEqual({ start: 10, end: 15 })
	expect(visibleAxisRange(createAxis(100, 2), 300)).toEqual({ start: 2, end: 5 })
})

test("a hidden viewport reads an empty axis range at the origin", () => {
	expect(visibleAxisRange(createAxis(100, 2), 0)).toEqual({ start: 2, end: 2 })
	expect(visibleAxisRange(createAxis(100, 2), -40)).toEqual({ start: 2, end: 2 })
})

test("identity zoom and zoom out behave on an axis", () => {
	const axis = createAxis(100, 2)
	expect(zoomAxis(axis, 1, 5)).toEqual({ pixelsPerUnit: 100, origin: 2 })
	expect(zoomAxis(axis, 0.5, 5)).toEqual({ pixelsPerUnit: 50, origin: -1 })
})

test("zoom rejects a bad factor or a bad anchor unit", () => {
	const axis = createAxis(4, 10)
	expect(() => zoomAxis(axis, 0, 13)).toThrow(RangeError)
	expect(() => zoomAxis(axis, -2, 13)).toThrow(RangeError)
	expect(() => zoomAxis(axis, Number.NaN, 13)).toThrow(RangeError)
	expect(() => zoomAxis(axis, Number.POSITIVE_INFINITY, 13)).toThrow(RangeError)
	expect(() => zoomAxis(axis, 2, Number.NaN)).toThrow(RangeError)
	expect(() => zoomAxis(axis, 2, Number.POSITIVE_INFINITY)).toThrow(RangeError)
})

test("axis geometry matches time geometry over the same cases", () => {
	const cases: Array<[number, number, number, number, number]> = [
		[100, 2, 5, 2, 300],
		[50, 4, 6, 0.5, 100],
		[4, 10, 13, 2, 20],
		[2.5, -1.5, 4.5, 1, 25]
	]
	for (const [density, origin, units, factor, viewport] of cases) {
		const axis = createAxis(density, origin)
		const scale = createScale(density, origin)
		expect(unitsToPixels(units, axis)).toBe(secondsToPixels(units, scale))
		expect(pixelsToUnits(units, axis)).toBe(pixelsToSeconds(units, scale))
		expect(visibleAxisRange(axis, viewport)).toEqual(visibleRange(scale, viewport))
		const zoomedAxis = zoomAxis(axis, factor, units)
		const zoomedScale = zoomScale(scale, factor, units)
		expect(zoomedAxis.pixelsPerUnit).toBe(zoomedScale.pixelsPerSecond)
		expect(zoomedAxis.origin).toBe(zoomedScale.scrollSeconds)
		expect(unitsToPixels(units, zoomedAxis)).toBe(secondsToPixels(units, zoomedScale))
	}
})

test("the barrel exports the axis API", () => {
	const axis: Axis = createAxisFromBarrel(4, 10)
	const zoomed: Axis = zoomAxisFromBarrel(axis, 2, 13)
	const range: AxisRange = visibleAxisRangeFromBarrel(axis, 20)
	expect(unitsToPixelsFromBarrel(13, axis)).toBe(12)
	expect(pixelsToUnitsFromBarrel(12, axis)).toBe(13)
	expect(zoomed).toEqual({ pixelsPerUnit: 8, origin: 11.5 })
	expect(range).toEqual({ start: 10, end: 15 })
})
