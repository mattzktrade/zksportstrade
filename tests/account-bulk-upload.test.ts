import assert from "node:assert/strict"
import test from "node:test"
import {
  ACCOUNT_BULK_MAX_ROWS,
  ACCOUNT_BULK_TEMPLATE_CSV,
  accountBulkKey,
  accountBulkRecordsFromMatrix,
  parseAccountBulkCsv,
  parseAccountBulkRecords,
  type BulkUploadDefaults,
} from "../lib/crm/account-bulk-upload"
import { accountBulkReportCsv, planAccountBulkImport } from "../lib/crm/account-bulk-match"
import { normaliseBulkPhone, phonesMatch } from "../lib/crm/phone-normalise"

const defaults: BulkUploadDefaults = {
  source: "marketing",
  accountTypes: ["travel_agency"],
  ownerProfileId: null,
}

test("parses the template with two contacts at one company and a nameless-company contact", () => {
  const parsed = parseAccountBulkCsv(ACCOUNT_BULK_TEMPLATE_CSV, defaults)
  assert.equal(parsed.totalRows, 3)
  assert.equal(parsed.validRows, 3)
  assert.equal(parsed.errorRows, 0)

  const company = parsed.rows[0]
  assert.equal(company?.accountName, "Apex Travel")
  assert.equal(company?.contactName, "Jane Smith")
  assert.equal(company?.email, "jane@apex.example")
  assert.deepEqual(company?.accountTypes, ["travel_agency"])
  assert.equal(company?.source, "marketing")
  assert.equal(company?.ownerProfileId, null)

  const second = parsed.rows[1]
  assert.equal(second?.accountName, "Apex Travel")
  assert.equal(second?.contactName, "Sam Lee")

  const person = parsed.rows[2]
  assert.equal(person?.accountName, "John Doe")
  assert.equal(person?.contactName, "John Doe")
  assert.deepEqual(person?.accountTypes, ["direct_client"])
    assert.ok(person?.warnings.some((warning) => warning.includes("direct client")))
    assert.equal(person?.accountNameFromContact, true)
    assert.equal(company?.accountNameFromContact, false)
})

test("builds a contact name from first and last columns when company is missing", () => {
  const csv = [
    "First name,Last name,Email",
    "Priya,Shah,priya@example.com",
  ].join("\n")
  const parsed = parseAccountBulkCsv(csv, defaults)
  assert.equal(parsed.validRows, 1)
  assert.equal(parsed.rows[0]?.contactName, "Priya Shah")
  assert.equal(parsed.rows[0]?.accountName, "Priya Shah")
  assert.deepEqual(parsed.rows[0]?.accountTypes, ["direct_client"])
})

test("keeps a row with an invalid email and moves the email into the contact note", () => {
  const csv = [
    "Account name,Contact name,Email",
    "Apex Travel,Jane Smith,not-an-email",
    "Apex Travel,Sam Lee,sam@apex.example",
  ].join("\n")
  const parsed = parseAccountBulkCsv(csv, defaults)
  assert.equal(parsed.totalRows, 2)
  assert.equal(parsed.validRows, 2)
  assert.equal(parsed.rows[0]?.email, null)
  assert.ok(parsed.rows[0]?.warnings.some((warning) => warning.includes("not-an-email")))
  assert.ok(parsed.rows[0]?.contactNotes?.includes("not-an-email"))
  assert.equal(parsed.rows[1]?.contactName, "Sam Lee")
})

test("maps common account-type and source aliases", () => {
  const csv = [
    "Organisation,Contact name,Account type,Source",
    "Summit Tickets,Alex Cole,Ticket agent,Campaign landing page",
  ].join("\n")
  const parsed = parseAccountBulkCsv(csv, {
    source: "manual",
    accountTypes: [],
    ownerProfileId: null,
  })
  assert.equal(parsed.validRows, 1)
  assert.deepEqual(parsed.rows[0]?.accountTypes, ["ticket_agent"])
  assert.equal(parsed.rows[0]?.source, "marketing")
  assert.equal(parsed.rows[0]?.accountName, "Summit Tickets")
})

test("requires a contact name when there is no email or phone to save it under", () => {
  const parsed = parseAccountBulkCsv("Account name,Job title\nApex Travel,Director", defaults)
  assert.equal(parsed.validRows, 0)
  assert.equal(parsed.errorRows, 1)
  assert.ok(parsed.rows[0]?.errors.some((error) => error.includes("Contact name")))
})

test("saves a nameless row under its email", () => {
  const parsed = parseAccountBulkCsv("Account name,Email\nApex Travel,jane@apex.example", defaults)
  assert.equal(parsed.validRows, 1)
  assert.equal(parsed.rows[0]?.contactName, "jane@apex.example")
})

test("rejects files over the row cap", () => {
  const header = "Contact name,Email"
  const rows = Array.from({ length: ACCOUNT_BULK_MAX_ROWS + 1 }, (_, i) => `Person ${i},p${i}@example.com`)
  assert.throws(
    () => parseAccountBulkCsv([header, ...rows].join("\n"), defaults),
    /2000 rows or fewer/,
  )
})

test("groups the same company name onto one account key regardless of casing", () => {
  const csv = [
    "Account name,Contact name,Email",
    "Apex Travel,Jane Smith,jane@apex.example",
    "apex travel,Sam Lee,sam@apex.example",
    "APEX TRAVEL,Pat Cole,pat@apex.example",
  ].join("\n")
  const parsed = parseAccountBulkCsv(csv, defaults)
  assert.equal(parsed.validRows, 3)
  const keys = new Set(parsed.rows.map((row) => accountBulkKey(row.accountName)))
  assert.equal(keys.size, 1)
  assert.equal([...keys][0], "apex travel")
})

test("matches owner by staff name or email and errors on unknown owners", () => {
  const staff = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Alex Reed",
      email: "alex@zk.example",
    },
  ]
  const withStaff = { ...defaults, staff }
  const csv = [
    "Account name,Contact name,Email,Owner",
    "Apex Travel,Jane Smith,jane@apex.example,Alex Reed",
    "Apex Travel,Sam Lee,sam@apex.example,alex@zk.example",
    "Summit Tickets,Pat Cole,pat@summit.example,Not A Person",
  ].join("\n")
  const parsed = parseAccountBulkCsv(csv, withStaff)
  assert.equal(parsed.validRows, 2)
  assert.equal(parsed.errorRows, 1)
  assert.equal(parsed.rows[0]?.ownerProfileId, staff[0].id)
  assert.equal(parsed.rows[0]?.ownerName, "Alex Reed")
  assert.equal(parsed.rows[1]?.ownerProfileId, staff[0].id)
  assert.ok(parsed.rows[2]?.errors.some((error) => error.includes("not a recognised staff member")))
})

test("uses the default owner when the Owner column is blank", () => {
  const staff = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Alex Reed",
      email: "alex@zk.example",
    },
  ]
  const parsed = parseAccountBulkCsv(
    "Account name,Contact name,Email,Owner\nApex Travel,Jane Smith,jane@apex.example,",
    { ...defaults, staff, ownerProfileId: staff[0].id },
  )
  assert.equal(parsed.validRows, 1)
  assert.equal(parsed.rows[0]?.ownerProfileId, staff[0].id)
  assert.equal(parsed.rows[0]?.ownerName, "Alex Reed")
})

test("normalises only phones whose country is proven", () => {
  const uae = { defaultCountry: "AE" }
  assert.deepEqual(
    [normaliseBulkPhone("569901897", uae).value, normaliseBulkPhone("569901897", uae).status],
    ["+971569901897", "certain"],
  )
  assert.equal(normaliseBulkPhone("0501090190", uae).value, "+971501090190")
  assert.equal(normaliseBulkPhone("971585226681", uae).value, "+971585226681")
  assert.equal(normaliseBulkPhone("'+79172343420", uae).value, "+79172343420")
  assert.equal(normaliseBulkPhone("'+33612046946", uae).value, "+33612046946")
  assert.equal(normaliseBulkPhone("7143267512", { ...uae, country: "United States" }).value, "+17143267512")
  assert.equal(normaliseBulkPhone("559214700", { ...uae, country: "United Arab Emirates" }).value, "+971559214700")

  for (const [raw, country] of [
    ["2266066128", null],
    ["754835768", null],
    ["7973124217", null],
    ["58510507", "United Arab Emirates"],
    ["9569589526", "Italy"],
    ["562142262", "Philippines"],
    ["585358633", "Singapore"],
  ] as const) {
    const result = normaliseBulkPhone(raw, { ...uae, country })
    assert.equal(result.status, "check", `${raw} should be flagged`)
    assert.equal(result.value, raw, `${raw} should be kept as typed`)
  }
  assert.equal(normaliseBulkPhone("", uae).status, "empty")
  assert.equal(normaliseBulkPhone("569901897", {}).status, "check")
})

test("phonesMatch compares a local number against the same number with its country code", () => {
  assert.equal(phonesMatch("+971 56 990 1897", "0569901897"), true)
  assert.equal(phonesMatch("+17143267512", "7143267512"), true)
  assert.equal(phonesMatch("7143267512", "7143267511"), false)
  assert.equal(phonesMatch("1234567", "1234567"), false)
})

function simulatorRows(csv: string) {
  return parseAccountBulkCsv(csv, { ...defaults, accountTypes: [], phoneCountry: "AE" }).rows
}

test("plans the simulator sheet: new people, in-sheet duplicates, CRM matches and name clashes", () => {
  const rows = simulatorRows(
    [
      "Name,Phone,Email,Country",
      "A Nabil alsoufi,569901897,nabil.alsoufi@iwc.com,",
      "Alex,509123452,alexbunoni12@hotmail.com,",
      "Andrei,'+79172343420,semen31031980@gmail-com,",
      "Azam,7143267512,azamd@icloud.com,",
      "Azam dadabhoy,7143267511,azamd@icloud.com,United States",
      "Aslan,,aslan@gmail.com,",
      "Chris,564809780,cgwhitehouse@hotmail.com,United Arab Emirates",
      "Andrey,585232301,,",
    ].join("\n"),
  )
  const plan = planAccountBulkImport(rows, {
    accounts: [
      { id: "acc-alex", name: "Alex", email: "alex.other@example.com", phone: null, billingCountry: null },
      { id: "acc-chris", name: "Chris Whitehouse", email: null, phone: null, billingCountry: null },
      { id: "acc-andrey", name: "Andrey K", email: null, phone: "+971 58 523 2301", billingCountry: null },
    ],
    contacts: [
      { id: "con-chris", accountId: "acc-chris", name: "Chris Whitehouse", email: "cgwhitehouse@hotmail.com", phone: null },
    ],
  })
  const byRow = new Map(plan.rows.map((row) => [row.rowNumber, row]))

  assert.equal(byRow.get(2)?.outcome, "create")
  assert.equal(byRow.get(2)?.phone, "+971569901897")

  assert.equal(byRow.get(3)?.outcome, "create")
  assert.equal(byRow.get(3)?.accountName, "Alex (alexbunoni12@hotmail.com)")
  assert.ok(byRow.get(3)?.warnings.some((warning) => warning.startsWith("Possible duplicate")))

  assert.equal(byRow.get(4)?.email, null)
  assert.equal(byRow.get(4)?.phone, "+79172343420")

  assert.equal(byRow.get(5)?.outcome, "create")
  assert.equal(byRow.get(5)?.phoneStatus, "check")
  assert.equal(byRow.get(6)?.outcome, "merge")
  assert.equal(byRow.get(6)?.mergedIntoRow, 5)
  const azam = plan.targets.find((target) => target.key === "new:5")
  assert.equal(azam?.contacts.length, 1)
  assert.equal(azam?.country, "United States")
  assert.ok(azam?.contacts[0]?.noteLines.some((line) => line.includes("7143267511")))

  assert.equal(byRow.get(7)?.outcome, "create")

  assert.equal(byRow.get(8)?.outcome, "match")
  assert.equal(byRow.get(8)?.matchedBy, "email")
  const chris = plan.targets.find((target) => target.existingAccountId === "acc-chris")
  assert.equal(chris?.contacts[0]?.existingContactId, "con-chris")
  assert.equal(chris?.contacts[0]?.phone, "+971564809780")

  assert.equal(byRow.get(9)?.outcome, "match")
  assert.equal(byRow.get(9)?.matchedBy, "phone")
  assert.equal(byRow.get(9)?.accountName, "Andrey K")

  assert.equal(plan.counts.total, 8)
  assert.equal(plan.counts.mergedInFile, 1)
  assert.equal(plan.counts.matchedExisting, 2)
  assert.equal(plan.counts.errors, 0)
})

test("reads an Excel matrix with the simulator headers", () => {
  const records = accountBulkRecordsFromMatrix([
    ["Name", "Phone", "Email", "Country"],
    ["Adis", "585226681", "adis.todisco@gmail.com", ""],
    ["", "", "", ""],
  ])
  assert.equal(records.length, 1)
  const parsed = parseAccountBulkRecords(records, { ...defaults, phoneCountry: "AE" })
  assert.equal(parsed.rows[0]?.contactName, "Adis")
  assert.equal(parsed.rows[0]?.phone, "+971585226681")
})

test("report CSV lists every row with the typed and saved phone", () => {
  const rows = simulatorRows("Name,Phone,Email\nAatif,2266066128,susiwala43@gmail.com")
  const plan = planAccountBulkImport(rows, { accounts: [], contacts: [] })
  const csv = accountBulkReportCsv(plan.rows)
  assert.match(csv, /^Row,Outcome/)
  assert.match(csv, /2266066128,2266066128,Check/)
})
