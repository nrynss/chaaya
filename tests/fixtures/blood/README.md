# Blood fixture

Two small Blood packages that drive the tests of `@nrynss/chaaya/blood`.

- `studio` is the worked example in `docs/bindings.md`, plus `probe.blood`,
  whose exports reach each corner of the wire on purpose.
- `callback` imports one page function, so a test can act on the page while a
  call runs. Its `wire.blood` is a copy of the one in `studio`.

The built `studio.wasm` and `callback.wasm` are tracked, so the gate needs no
Blood compiler. They come from Blood 0.0.23. Rebuild them with that version
after any change to a source:

```sh
./tests/fixtures/blood/build.sh
```

The script also writes `BUILD.sha256`, the digest of every source and of both
modules. A Vitest check compares that record with the tree, so a source edited
without a rebuild fails the gate. The build is reproducible: the same compiler
gives the same bytes from any directory. Another compiler version may not.

Nothing here reaches the npm package, which ships `dist` alone.
