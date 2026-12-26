/**
 * Unit-independent axis geometry. An axis maps a caller unit position to
 * pixels under a density and an origin, and back again. The unit belongs to
 * the caller. It can be a document offset, a sample index, or any other
 * numeric position. The time scale runs on the same primitive helpers, so
 * seconds and caller units share one mapping.
 */
/** How a caller unit maps onto pixels. */
export interface Axis {
    /** How many pixels one caller unit covers. It stays finite and positive. */
    readonly pixelsPerUnit: number;
    /** The caller unit pinned to the left edge. It reads zero pixels. It stays finite. */
    readonly origin: number;
}
/** The caller units on screen for a viewport width in pixels. */
export interface AxisRange {
    /** The caller unit at the left edge. */
    readonly start: number;
    /** The caller unit at the right edge. */
    readonly end: number;
}
/**
 * Build an axis. The origin is a caller unit and reads zero pixels. A non
 * finite or non positive density throws. A non finite origin throws. No
 * later mapping then divides by zero or drifts.
 *
 * At 4 pixels per unit with origin 10, unit 13 reads 12 pixels. Zooming an
 * axis by 2 about unit 13 moves the origin to 11.5. Unit 13 still reads 12
 * pixels on the zoomed axis.
 */
export declare function createAxis(pixelsPerUnit: number, origin?: number): Axis;
/**
 * Read the pixel for a caller unit. The origin unit reads zero. Fractional
 * units map without rounding. Negative positions map left of the origin.
 */
export declare function unitsToPixels(units: number, axis: Axis): number;
/**
 * Read the caller unit for a pixel. This inverts the forward map, so a
 * pixel offset turns back into caller units without a second rounding.
 */
export declare function pixelsToUnits(pixels: number, axis: Axis): number;
/**
 * Read the caller units on screen for a viewport width in pixels. A width
 * at or below zero reads an empty range at the origin.
 */
export declare function visibleAxisRange(axis: Axis, viewportPixels: number): AxisRange;
/**
 * Zoom an axis about an anchor caller unit. The anchor keeps its pixel. A
 * factor of one reads the same axis back. A non finite or non positive
 * factor throws. A non finite anchor throws.
 */
export declare function zoomAxis(axis: Axis, factor: number, anchor: number): Axis;
/** Throw when a value is not finite and positive. The label names the value. */
export declare function assertFinitePositive(value: number, label: string): void;
/** Throw when a value is not finite. The label names the value. */
export declare function assertFinite(value: number, label: string): void;
/** Map one caller unit to pixels from primitive fields. No object is built. */
export declare function forwardOnAxis(units: number, pixelsPerUnit: number, origin: number): number;
/** Map one pixel back to a caller unit from primitive fields. */
export declare function inverseOnAxis(pixels: number, pixelsPerUnit: number, origin: number): number;
/** Read the range on screen from primitive fields. The viewport is in pixels. */
export declare function visibleRangeOnAxis(pixelsPerUnit: number, origin: number, viewportPixels: number): AxisRange;
/** Zoom primitive fields about an anchor caller unit. */
export declare function zoomOnAxis(pixelsPerUnit: number, origin: number, factor: number, anchor: number): Axis;
