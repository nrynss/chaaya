/**
 * The Blood binding. A Blood module compiled to WebAssembly computes the
 * state and decides what the page should do. Chaaya's classes own the stream,
 * the microphone and the media element.
 *
 * `loadBlood` loads a module. `observe` sends an observable's changes to an
 * export, `send` sends what the user did, and the module's answer carries the
 * next state and the commands to run. It moves behaviour data. Raw audio
 * samples do not belong on this wire.
 */
export { loadBlood } from "./app.js";
export type { BloodApp, BloodCommands, BloodOptions, BloodTarget } from "./app.js";
export { BloodError } from "./error.js";
export type { BloodErrorCode } from "./error.js";
export type { BloodModuleSource } from "./instance.js";
