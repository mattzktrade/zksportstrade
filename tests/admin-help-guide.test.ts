import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  DEFAULT_HELP_TOPIC,
  HELP_TOPIC_IDS,
  HELP_TOPICS,
  isHelpTopicId,
  searchHelp,
} from "../lib/admin/help-guide"

describe("admin help guide", () => {
  it("has unique topic ids matching the public list", () => {
    const ids = HELP_TOPICS.map((topic) => topic.id)
    assert.deepEqual(ids, [...HELP_TOPIC_IDS])
    assert.equal(new Set(ids).size, ids.length)
  })

  it("starts on getting started and every topic has usable copy", () => {
    assert.equal(DEFAULT_HELP_TOPIC, "start")
    for (const topic of HELP_TOPICS) {
      assert.ok(topic.nav.trim())
      assert.ok(topic.title.trim())
      assert.ok(topic.summary.trim())
      assert.ok(topic.blocks.length > 0)
    }
  })

  it("finds selling and stock topics from everyday words", () => {
    const brochure = searchHelp("brochure")
    assert.ok(brochure.topics.some((topic) => topic.id === "sales"))
    assert.ok(brochure.questions.some((item) => item.q.toLowerCase().includes("brochure")))

    const guestGuide = searchHelp("guest guide")
    assert.ok(guestGuide.topics.some((topic) => topic.id === "sales"))
    assert.ok(guestGuide.questions.some((item) => item.q.toLowerCase().includes("guest guide")))

    const ready = searchHelp("ready to send")
    assert.ok(ready.topics.some((topic) => topic.id === "sales"))

    const stock = searchHelp("purchase order")
    assert.ok(stock.topics.some((topic) => topic.id === "inventory"))

    const questions = searchHelp("password")
    assert.ok(questions.questions.some((item) => item.q.toLowerCase().includes("password")))

    const leads = searchHelp("leads")
    assert.ok(leads.topics.some((topic) => topic.id === "sales"))

    const meta = searchHelp("meta")
    assert.ok(meta.topics.some((topic) => topic.id === "sales"))
    assert.ok(meta.questions.some((item) => /meta/i.test(item.q) || /meta/i.test(item.a)))

    const templates = searchHelp("templates")
    assert.ok(templates.topics.some((topic) => topic.id === "pages" || topic.id === "sales" || topic.id === "marketing"))

    const newsletter = searchHelp("newsletter")
    assert.ok(newsletter.topics.some((topic) => topic.id === "marketing"))

    const assistant = searchHelp("assistant")
    assert.ok(assistant.topics.some((topic) => topic.id === "assistant"))
    assert.ok(assistant.questions.some((item) => /whatsapp/i.test(item.q) || /whatsapp/i.test(item.a)))

    const waNotify = searchHelp("replies on WhatsApp")
    assert.ok(waNotify.questions.some((item) => /email when someone replies on WhatsApp/i.test(item.q)))

    const emailReplies = searchHelp("email replies")
    assert.ok(emailReplies.topics.some((topic) => topic.id === "assistant"))
    assert.ok(emailReplies.questions.some((item) => /email replies/i.test(item.q)))

    const grok = searchHelp("Grok Bot")
    assert.ok(grok.topics.some((topic) => topic.id === "assistant" || topic.id === "pages"))
    assert.ok(grok.questions.some((item) => /Grok Bot/i.test(item.q)))

    const checkIn = searchHelp("check-in")
    assert.ok(checkIn.topics.some((topic) => topic.id === "after-sale" || topic.id === "questions"))
    assert.ok(checkIn.questions.some((item) => /check guests in/i.test(item.q)))

    const headshot = searchHelp("headshot")
    assert.ok(headshot.questions.some((item) => /headshot/i.test(item.q)))

    const walkUp = searchHelp("walk-up")
    assert.ok(walkUp.questions.some((item) => /last-minute ticket/i.test(item.q)))

    const missingEvent = searchHelp("event we do not sell")
    assert.ok(missingEvent.topics.some((topic) => topic.id === "sales"))
    assert.ok(missingEvent.questions.some((item) => /enquiry for an event we do not sell/i.test(item.q)))
  })

  it("ignores unknown hashes", () => {
    assert.equal(isHelpTopicId("start"), true)
    assert.equal(isHelpTopicId("not-a-topic"), false)
  })
})
