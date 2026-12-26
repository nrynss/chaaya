/** Where a module comes from. A `fetch` promise works as it is. */
export type BloodModuleSource = BufferSource | Response | WebAssembly.Module;
type WasmFunction = (...args: number[]) => unknown;
/** One Blood instance, and the only code that touches its memory. */
export declare class BloodInstance {
    #private;
    constructor(exports: WebAssembly.Exports);
    /** Find an export, or throw `missing_export`. */
    find(name: string): WasmFunction;
    /** Send bytes to an export and return a copy of the bytes it answers. */
    call(name: string, input: Uint8Array): Uint8Array<ArrayBuffer>;
}
/** Instantiate a module and run its constructors once. */
export declare function instantiate(source: BloodModuleSource | PromiseLike<BloodModuleSource>, imports: WebAssembly.Imports): Promise<BloodInstance>;
export {};
