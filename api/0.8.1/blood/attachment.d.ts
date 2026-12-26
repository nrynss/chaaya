/**
 * Attach a target, or join the attachment another observation holds.
 *
 * A stream hands every caller of `attach()` the same teardown, and it closes
 * for good on the first one that runs. The first observation therefore
 * attaches, and the last one to end runs the teardown, at once.
 *
 * Returns the release, which the caller runs once.
 */
export declare function shareAttachment(target: {
    attach(): () => void;
}): () => void;
