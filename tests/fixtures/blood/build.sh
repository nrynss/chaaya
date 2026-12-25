#!/usr/bin/env bash
# Rebuild the two Blood fixture modules and record what they were built from.
# The gate never runs this. It needs the Blood compiler, and the gate checks
# the record instead.
set -euo pipefail
cd "$(dirname "$0")"

(cd studio && blood test)
for package in studio callback; do
	(
		cd "$package"
		blood check
		blood build "$package" --target wasm32-unknown-unknown --emit cdylib -o "../$package.wasm"
	)
	chmod 644 "$package.wasm"
done

{
	printf '# %s\n' "$(blood --version)"
	sha256sum -- build.sh */*.blood *.wasm
} >BUILD.sha256
