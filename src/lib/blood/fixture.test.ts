import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const root = new URL("../../../", import.meta.url)
const fixture = new URL("tests/fixtures/blood/", root)

function read(url: URL): string {
	return readFileSync(url, "utf8")
}

function sha256(path: string): string {
	return createHash("sha256").update(readFileSync(new URL(path, fixture))).digest("hex")
}

/** Every source and module in the fixture, as the build script lists them. */
function tracked(): string[] {
	return readdirSync(fileURLToPath(fixture), { recursive: true, encoding: "utf8" })
		.map((path) => path.replaceAll("\\", "/"))
		.filter((path) => /\.(blood|wasm|sh)$/.test(path))
		.sort()
}

test("the built modules match the sources they were built from", () => {
	const recorded = new Map(
		read(new URL("BUILD.sha256", fixture))
			.split("\n")
			.filter((line) => line !== "" && !line.startsWith("#"))
			.map((line) => [line.slice(66), line.slice(0, 64)] as const)
	)
	expect([...recorded.keys()].sort()).toEqual(tracked())
	for (const [path, digest] of recorded) {
		expect(sha256(path), `${path} changed. Run tests/fixtures/blood/build.sh.`).toBe(digest)
	}
})

test("both packages carry the same wire helper", () => {
	expect(sha256("callback/wire.blood")).toBe(sha256("studio/wire.blood"))
})

test("the documented Blood is the Blood that was compiled", () => {
	const docs = read(new URL("docs/bindings.md", root))
	for (const file of ["wire.blood", "studio.blood"]) {
		expect(docs, `${file} differs from its copy in docs/bindings.md`).toContain(
			`\`\`\`blood\n${read(new URL(`studio/${file}`, fixture))}\`\`\``
		)
	}
})

test("the documented page is the page the browser checks run", () => {
	const example = read(new URL("docs/examples/blood-studio.ts", root)).replace(
		/"\$lib\/(\w+)\/index\.js"/g,
		'"@nrynss/chaaya/$1"'
	)
	expect(read(new URL("docs/bindings.md", root))).toContain(`\`\`\`ts\n${example}\`\`\``)
})
