import assert from "node:assert/strict"
import { test } from "node:test"
import {
  getPlatformRuntimeMode,
  isNativePlatformMode,
  isSalesforceRuntimeEnabled,
} from "../lib/platform/runtime-mode"

test("the platform is native-only after Salesforce retirement", () => {
  assert.equal(getPlatformRuntimeMode(), "native")
  assert.equal(isNativePlatformMode(), true)
  assert.equal(isSalesforceRuntimeEnabled(), false)
})

test("legacy env flags cannot turn Salesforce back on", () => {
  delete process.env.ZK_PLATFORM_MODE
  process.env.ZK_PLATFORM_MODE = "legacy"

  assert.equal(getPlatformRuntimeMode(), "native")
  assert.equal(isSalesforceRuntimeEnabled(), false)
})
