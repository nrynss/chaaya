/** A packed answer, taken apart. */
export interface PackedAnswer {
    readonly refused: boolean;
    readonly at: number;
    readonly size: number;
}
/** One request the module made of the page. */
export interface BloodCommand {
    readonly name: string;
    readonly data: unknown;
}
/** A decoded step. `state` is absent when the module left the state alone. */
export interface BloodStep {
    readonly state?: unknown;
    readonly commands: readonly BloodCommand[];
}
/**
 * Take a packed answer apart and check it against the memory it points into.
 *
 * The low 32 bits are the address and the next 31 are the size. The top bit
 * marks a refusal. The module allocated the bytes at their exact size, so
 * there is no capacity to outgrow and nothing to truncate or retry.
 */
export declare function unpackAnswer(exportName: string, packed: unknown, memorySize: number, input: {
    readonly at: number;
    readonly size: number;
}): PackedAnswer;
/** A value as JSON text. JSON has no form for undefined or a function. */
export declare function encodeJson(what: string, value: unknown): string;
/** Read the bytes of an answer as `{ "state"?, "commands"? }`. */
export declare function decodeStep(exportName: string, bytes: Uint8Array): BloodStep;
