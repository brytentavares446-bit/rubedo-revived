# Tests

`tests/mocks/` is a small fake of the Minecraft Script API: players, blocks,
events, dynamic properties, slash command registration and chat. `test.mjs` runs
~80 scenarios against it (cheaters and legit players, every command, both builds).

```bash
npm test            # stable mode and beta mode
```

The mocks only model what the tests use. When you add a feature, add the API it
needs to `mocks/server/index.js`. Passing tests don't prove it works in-game;
they catch logic mistakes. Always try a real server too.
