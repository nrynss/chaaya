/** One attachment of a target, shared by every observation of it. */
interface Attachment {
	/** Observations that hold it. */
	users: number
	attaching: boolean
	/** Absent until `attach()` has returned it. */
	teardown?: () => void
}

/** The held attachments, by target. Two apps may observe one target, so this
 * belongs to neither. An entry lives exactly as long as it has a user. */
const held = new WeakMap<object, Attachment>()

/**
 * Attach a target, or join the attachment another observation holds.
 *
 * A stream hands every caller of `attach()` the same teardown, and it closes
 * for good on the first one that runs. The first observation therefore
 * attaches, and the last one to end runs the teardown, at once.
 *
 * Returns the release, which the caller runs once.
 */
export function shareAttachment(target: { attach(): () => void }): () => void {
	const shared = held.get(target) ?? { users: 0, attaching: false }
	// Registered before attach(), which may notify. A listener that observes the
	// target from in there joins this attachment.
	held.set(target, shared)
	shared.users += 1
	const release = (): void => {
		shared.users -= 1
		if (shared.users > 0) return
		// Forgotten before the teardown, which may notify too. A target observed
		// from in there is attached afresh.
		held.delete(target)
		shared.teardown?.()
	}
	// An attach() that threw left no teardown, so the next observation tries it
	// again for everyone who joined.
	if (shared.teardown === undefined && !shared.attaching) {
		shared.attaching = true
		try {
			const teardown: unknown = target.attach()
			if (typeof teardown !== "function") {
				throw new TypeError("attach() must return its teardown function.")
			}
			shared.teardown = teardown as () => void
		} catch (error) {
			release()
			throw error
		} finally {
			shared.attaching = false
		}
	}
	return release
}
