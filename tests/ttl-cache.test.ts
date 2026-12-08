import assert from "node:assert/strict"
import test from "node:test"
import { forgetTtl, rememberTtl } from "../lib/server/ttl-cache"

test("rememberTtl returns the cached value within the ttl and shares in-flight loads", async () => {
  let loads = 0
  const key = `ttl-test-${Date.now()}`
  const load = async () => {
    loads += 1
    await new Promise((resolve) => setTimeout(resolve, 20))
    return loads
  }
  const [first, second] = await Promise.all([rememberTtl(key, 5_000, load), rememberTtl(key, 5_000, load)])
  assert.equal(first, 1)
  assert.equal(second, 1)
  assert.equal(await rememberTtl(key, 5_000, load), 1)
  assert.equal(loads, 1)
})

test("forgetTtl drops a key and prefix so the next read reloads", async () => {
  let loads = 0
  const prefix = `ttl-forget-${Date.now()}`
  const key = `${prefix}:board`
  await rememberTtl(key, 5_000, async () => {
    loads += 1
    return loads
  })
  forgetTtl(prefix)
  const next = await rememberTtl(key, 5_000, async () => {
    loads += 1
    return loads
  })
  assert.equal(next, 2)
  assert.equal(loads, 2)
})
