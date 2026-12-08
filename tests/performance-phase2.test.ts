import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

test("places-sold RPC matches TypeScript buckets and falls back to paging", () => {
  const sql = readFileSync("supabase/migrations/20261208130000_performance_phase2.sql", "utf8")
  const queries = readFileSync("lib/admin/package-sales-breakdown-queries.ts", "utf8")
  const missing = readFileSync("lib/supabase/missing-rpc.ts", "utf8")
  assert.match(sql, /create or replace function public\.classify_sales_channel_bucket/)
  assert.match(sql, /when 'native_deal' then 'offline'/)
  assert.match(sql, /create or replace function public\.package_sales_breakdown_batch/)
  assert.match(sql, /security invoker/)
  assert.match(sql, /0::int as salesforce_open_pipeline/)
  assert.match(queries, /package_sales_breakdown_batch/)
  assert.match(queries, /loadBreakdownFromRows/)
  assert.match(queries, /isMissingRpcError/)
  assert.match(missing, /PGRST202/)
  assert.doesNotMatch(queries, /ids\.length > 0 && data\.length === 0/)
})

test("account facts still run in TypeScript after a one-shot SQL payload", () => {
  const sql = readFileSync("supabase/migrations/20261208130000_performance_phase2.sql", "utf8")
  const facts = readFileSync("lib/crm/account-facts.ts", "utf8")
  assert.match(sql, /create or replace function public\.crm_account_facts_payload/)
  assert.match(sql, /security invoker/)
  assert.match(facts, /crm_account_facts_payload/)
  assert.match(facts, /buildAccountFacts/)
  assert.match(facts, /fromRpc/)
})

test("hot CRM select policies evaluate is_cms_staff once per query", () => {
  const sql = readFileSync("supabase/migrations/20261208130000_performance_phase2.sql", "utf8")
  assert.match(sql, /crm_accounts_staff_select/)
  assert.match(sql, /crm_contacts_staff_select/)
  assert.match(sql, /deals_staff_select/)
  assert.match(sql, /deal_line_items_staff_select/)
  assert.match(sql, /using \(\(select public\.is_cms_staff\(\)\)\)/)
  assert.doesNotMatch(sql, /using \(public\.is_cms_staff\(\)\)/)
})

test("deal board lists stay slim and load finance only for the open deal", () => {
  const deals = readFileSync("lib/crm/deals.ts", "utf8")
  const page = readFileSync("app/(admin)/admin/deals/board-actions.ts", "utf8")
  const enquiries = readFileSync("app/(admin)/admin/enquiries/actions.ts", "utf8")
  assert.match(
    deals,
    /id, package_id, quantity, sourcing_mode, reservation_status, packages\(name, race_id\)/,
  )
  assert.match(page, /getDealListRows\(\{ stages: DEAL_BOARD_STAGES, summary: true \}\)/)
  assert.match(page, /getDealListRows\(\{ ids: \[selectedId\] \}\)/)
  assert.match(enquiries, /getDealListRows\(\{ stages: ENQUIRY_PIPELINE_STAGES, summary: true \}\)/)
  assert.doesNotMatch(page, /includeFinance: true/)
})

test("account pickers search instead of loading every CRM account on the page", () => {
  const workspace = readFileSync("lib/crm/load-deal-workspace-options.ts", "utf8")
  const enquiries = readFileSync("app/(admin)/admin/enquiries/page.tsx", "utf8")
  const salesList = readFileSync("app/(admin)/admin/inventory/sales-list/page.tsx", "utf8")
  const dealsClient = readFileSync("app/(admin)/admin/deals/deals-client.tsx", "utf8")
  assert.doesNotMatch(workspace, /getCrmAccountOptions/)
  assert.match(workspace, /accountOptions: \[\]/)
  assert.match(enquiries, /accountOptions=\{\[\]\}/)
  assert.match(salesList, /accountOptions=\{\[\]\}/)
  assert.match(dealsClient, /crmAccountOptionFromListedParty/)
})

test("operations supporting data is scoped to the workflow rows on the page", () => {
  const page = readFileSync("app/(admin)/admin/operations/page.tsx", "utf8")
  const workflow = readFileSync("lib/admin/workflow-views.ts", "utf8")
  assert.match(page, /getOperationsSupportingData\(\{ orderIds, dealIds, unlinkedDealIds \}\)/)
  assert.match(workflow, /rememberTtl\("operations-workflow-rows"/)
  assert.match(workflow, /rememberTtl\(cacheKey, ADMIN_READ_TTL_MS, \(\) => loadWorkflowOrderRows/)
})

test("hot admin lists paint from session cache instead of a second spinner", () => {
  const enquiries = readFileSync("app/(admin)/admin/enquiries/page.tsx", "utf8")
  const deals = readFileSync("app/(admin)/admin/deals/page.tsx", "utf8")
  const leads = readFileSync("app/(admin)/admin/leads/page.tsx", "utf8")
  const detail = readFileSync("app/(admin)/admin/deals/[dealId]/page.tsx", "utf8")
  const catalog = readFileSync("app/(admin)/admin/catalog/[packageId]/page.tsx", "utf8")
  const leadsClient = readFileSync("app/(admin)/admin/leads/leads-client.tsx", "utf8")
  const enquiriesBoard = readFileSync("app/(admin)/admin/enquiries/enquiries-board-client.tsx", "utf8")
  const dealsBoard = readFileSync("app/(admin)/admin/deals/deals-board-client.tsx", "utf8")
  const catalogClient = readFileSync("app/(admin)/admin/catalog/catalog-inventory-client.tsx", "utf8")
  for (const source of [enquiries, deals, leads, detail, catalog]) {
    assert.doesNotMatch(source, /next\/dynamic/)
    assert.doesNotMatch(source, /PageLoadingSpinner/)
  }
  assert.match(leadsClient, /readLeadsClientCache/)
  assert.match(enquiriesBoard, /readEnquiriesClientCache/)
  assert.match(dealsBoard, /readDealsClientCache/)
  assert.match(catalogClient, /InventoryWorkspace/)
  assert.doesNotMatch(catalogClient, /nextDynamic\(\s*\(\) => import\("@\/components\/admin\/inventory-workspace"/)
})

test("admin list thumbs are lazy 160px images and the gallery mounts one slide", () => {
  const workspace = readFileSync("components/admin/inventory-workspace.tsx", "utf8")
  const gallery = readFileSync("components/package-gallery.tsx", "utf8")
  assert.match(workspace, /toDisplayImageUrl\(row\.image, \{ variant: large \? "card" : "list" \}\)/)
  assert.match(workspace, /loading="lazy"/)
  assert.match(workspace, /\[content-visibility:auto\]/)
  assert.match(gallery, /const current = count === 0 \? null : images\[/)
  assert.doesNotMatch(gallery, /images\.map\(/)
})

test("holds page does not load the full catalog list", () => {
  const page = readFileSync("app/(admin)/admin/inventory/page.tsx", "utf8")
  assert.match(page, /getInventoryHoldPackageOptions/)
  assert.doesNotMatch(page, /getAdminCatalogListRows/)
  assert.match(page, /AdminRouteShell/)
})

test("admin dashboard counts stay separate from the sales chart payload", () => {
  const model = readFileSync("lib/admin/admin-dashboard-model.ts", "utf8")
  const sales = readFileSync("lib/admin/dashboard-sales.ts", "utf8")
  assert.match(model, /count: "exact", head: true/)
  assert.match(model, /pipelineDeals: \[\]/)
  assert.match(sales, /\.in\("order_id", chunk\)\.eq\("fulfilment_status", "cancelled"\)/)
})
