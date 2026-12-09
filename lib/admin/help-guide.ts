export const HELP_TOPIC_IDS = [
  "start",
  "pages",
  "rules",
  "sales",
  "sales-process",
  "marketing",
  "assistant",
  "inventory",
  "portal",
  "after-sale",
  "questions",
] as const

export type HelpTopicId = (typeof HELP_TOPIC_IDS)[number]

export type HelpCard = {
  title: string
  body: string
  href?: string
}

export type HelpBlock =
  | { type: "p"; text: string }
  | { type: "steps"; title?: string; items: string[] }
  | { type: "bullets"; title?: string; items: string[] }
  | { type: "cards"; title?: string; items: HelpCard[] }
  | { type: "doDont"; do: string[]; dont: string[] }
  | { type: "callout"; tone: "tip" | "warn" | "info"; title: string; text: string }
  | { type: "roles"; items: Array<{ role: string; items: string[] }> }
  | { type: "qa"; items: Array<{ q: string; a: string }> }

export type HelpTopic = {
  id: HelpTopicId
  nav: string
  title: string
  summary: string
  keywords: string[]
  blocks: HelpBlock[]
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "start",
    nav: "Getting started",
    title: "Getting started",
    summary: "A short first-day guide. You do not need to learn every screen.",
    keywords: ["start", "onboarding", "login", "dashboard", "first day", "team", "how to", "begin", "search", "lead", "leads"],
    blocks: [
      {
        type: "p",
        text: "This is ZK’s office system. Use it for clients, stock, deals, invoices, and delivering tickets. The trade portal and website are still there — this admin area is for the ZK team.",
      },
      {
        type: "callout",
        tone: "info",
        title: "You can ignore most of it at first",
        text: "Open Dashboard, then use the pages for your job. If you are unsure, stop and ask — do not guess with stock, invoices, or cancellations.",
      },
      {
        type: "steps",
        title: "Your first ten minutes",
        items: [
          "Log in with the email and password you were given. You should land on Dashboard.",
          "Check Dashboard for jobs waiting today. Admins see approvals and sales; operations staff and Chelley see deadlines, stock, and supplier payments; sales staff see unassigned enquiries, their pipeline, and their own sales.",
          "Check the dashboard queues and any tasks assigned to you.",
          "Use the search bar at the top to jump to an order, client, contact, deal, or event. Click the result to open it.",
          "Use the left menu to move around. On a phone, open it with the menu button at the top left.",
          "Come back to Help whenever you need. Search at the top of this page for words like deal, hold, or invoice.",
        ],
      },
      {
        type: "cards",
        title: "The usual offline sale",
        items: [
          {
            title: "1. Find or add the client",
            body: "Sales → Accounts. Search first so you do not create a second copy of the same company.",
            href: "/admin/leads",
          },
          {
            title: "2. Create the enquiry",
            body: "Inventory → Sales list. Pick the product, then Create deal. It lands in Sales → Enquiries until a booking form is ready to send.",
            href: "/admin/inventory/sales-list",
          },
          {
            title: "3. Prepare the booking form",
            body: "When you are ready to send a booking form, convert the enquiry to a Deal. Sales and finance can save the form and notify an admin. Only an admin can send it to the client. Stock is held for 7 days at that point, not when the form is saved.",
            href: "/admin/deals",
          },
          {
            title: "4. Both sides sign",
            body: "The client signs first. Then an admin or finance countersigns. After that the invoice is created in Xero automatically.",
          },
          {
            title: "5. Hand over",
            body: "Finance watches payment. Operations collects guests, suppliers, and delivery.",
            href: "/admin/operations",
          },
        ],
      },
      {
        type: "roles",
        items: [
          {
            role: "If you sell",
            items: [
              "Live in Accounts, Enquiries, Sales list, and Deals.",
              "Create enquiries, deals and holds. Prepare booking forms, then notify an admin to send them.",
              "Do not approve random portal users or change website visibility unless you mean to.",
            ],
          },
          {
            role: "If you fulfil",
            items: [
              "Live in Operations once a deal is signed.",
              "Request guests, assign the supplier, mark tickets ready, then delivered.",
              "Do not cancel paid orders from here.",
            ],
          },
          {
            role: "If you do finance",
            items: [
              "Live in Finance. Check awaiting payment and overdue.",
              "You can also create deals and accounts, manage stock, purchase orders, and suppliers, and run Operations.",
              "You can be a deal owner, and you can assign owners on deals and accounts.",
              "Invoices are created in Xero after both signatures (or after a portal/website booking).",
              "You can prepare and countersign booking forms; an admin must send them to the client.",
              "Settings, team logins, and integrations stay with an admin.",
              "Cancelling an order here does not void the Xero invoice. Finance updates that invoice in Xero.",
            ],
          },
          {
            role: "If you look after the system",
            items: [
              "Settings is for team logins and Xero / website connections.",
              "Manage inventory, purchase orders, and what is live on the portal or website.",
              "CRM Imports is only for spreadsheet loads you have been asked to run.",
            ],
          },
        ],
      },
      {
        type: "callout",
        tone: "tip",
        title: "Salesforce is gone",
        text: "Day-to-day selling, stock, and fulfilment now happen here. You do not need Salesforce for new work. Historical deals from the old system are already in Accounts and Deals.",
      },
    ],
  },
  {
    id: "pages",
    nav: "What each page does",
    title: "What each page does",
    summary: "One-line explanations of the left menu, so you know where to click.",
    keywords: ["menu", "navigation", "pages", "what does", "where", "dashboard", "marketing", "templates", "mcp", "grok"],
    blocks: [
      {
        type: "p",
        text: "If a name is greyed out, it is not built yet.",
      },
      {
        type: "cards",
        title: "Home",
        items: [
          {
            title: "Dashboard",
            body: "Your starting point. Admins see sales and approvals. Operations staff and Chelley see deadlines, stock, and supplier payments. Sales staff see unassigned enquiries, pipeline, and their own confirmed sales. Click through to the real page.",
            href: "/admin",
          },
        ],
      },
      {
        type: "cards",
        title: "Portal — trade partners who log in",
        items: [
          {
            title: "Pending users",
            body: "People who registered for the trade portal and are waiting for approval. Only approve people you know.",
            href: "/admin/pending-users",
          },
          {
            title: "Paddock requests",
            body: "Bookings that need ZK approval (for example Paddock Club). Approve or reject here. Approving creates the booking.",
            href: "/admin/booking-requests",
          },
          {
            title: "Holds",
            body: "Temporary stock hold for an approved trade-portal agent. Different from a Sales list hold (see Stock).",
            href: "/admin/inventory",
          },
          {
            title: "Agents",
            body: "Approved portal logins — the people who can browse and book online. Promote a trusted partner to Authorised so they can buy Paddock Club immediately. Not the same list as Sales → Accounts.",
            href: "/admin/agents",
          },
          {
            title: "Place order",
            body: "Book as if an approved agent checked out themselves. Creates a real order and invoice. Do not use this for a new offline client.",
            href: "/admin/place-order",
          },
        ],
      },
      {
        type: "cards",
        title: "Inventory — products and stock",
        items: [
          {
            title: "Sales list",
            body: "What we can sell. Open a product to create a deal, place a hold, or make a brochure or guest guide.",
            href: "/admin/inventory/sales-list",
          },
          {
            title: "Negative stock list",
            body: "Sold (or sourced) places we have not bought yet. These must be purchased or they stay a problem.",
            href: "/admin/inventory/negative-stock",
          },
          {
            title: "Manage inventory",
            body: "Edit products, add stock, and control whether something is live on the portal or website.",
            href: "/admin/catalog",
          },
          {
            title: "Events",
            body: "Races and other events. Create the event first, then add products under it.",
            href: "/admin/catalog/events",
          },
          {
            title: "Purchase orders",
            body: "Stock we bought from suppliers. Tick Paid when we have paid, and set a payment due date so overdue invoices stay visible.",
            href: "/admin/purchase-orders",
          },
          {
            title: "Suppliers",
            body: "Who we buy from. Used on purchase orders and on sourced (brokered) deals.",
            href: "/admin/suppliers",
          },
        ],
      },
      {
        type: "cards",
        title: "Sales — clients and pipeline",
        items: [
          {
            title: "Accounts",
            body: "Companies and people. Accounts and Contacts are the full directory.",
            href: "/admin/leads",
          },
          {
            title: "Enquiries",
            body: "Every enquiry moves forward through New, In conversation, Sourcing, Sourced and Deciding (see Sales process). Meta marketing leads arrive here automatically and can get a three-stage email and WhatsApp follow-up until they reply. If they ask about an event we do not list, create the event or product on the enquiry after searching — duplicates are blocked. Create a booking form on the enquiry. Sending it for approval, or sending it to the client, moves it to Deals. Not interested stays here, not on Deals Lost. Not interested and Expired each have their own tab: they are hidden from All and do not count toward Warm or Cold. Expired is for an enquiry whose events have all taken place: staff can set it, and it is applied automatically once every event on that enquiry is in the past. They also drop off Calls due now, follow-ups, next steps and the daily list. An enquiry that still has a future event stays on its current stage.",
            href: "/admin/enquiries",
          },
          {
            title: "Inbox",
            body: "WhatsApp and email inbox. Sent marketing follow-ups and customer replies land here. You can type a reply in the thread. The assistant can also draft from live stock and product copy if you ask it to.",
            href: "/admin/assistant",
          },
          {
            title: "Deals",
            body: "Booking form ready to send through signed, won, and lost. Portal bookings and website orders also show up here.",
            href: "/admin/deals",
          },
          {
            title: "Sales tracker",
            body: "Revenue by source, plus Demand — enquiries, Deals, and won/lost by event, product, and client type. Demand includes portal and website sales that are not already on a deal.",
            href: "/admin/sales-tracker",
          },
          {
            title: "Templates",
            body: "Moved to Marketing → Lead follow-up. Email and WhatsApp follow-up for Meta marketing leads.",
            href: "/admin/marketing/follow-up",
          },
          // CRM imports is hidden from Sales nav. Restore this card if the page is shown again.
          // {
          //   title: "CRM imports",
          //   body: "Salesforce contact and opportunity CSVs, plus the sales ledger spreadsheet that fills deal date, paid status and invoice number on existing deals. Unmatched ledger rows can be downloaded for review.",
          //   href: "/admin/imports",
          // },
        ],
      },
      {
        type: "cards",
        title: "After a sale",
        items: [
          {
            title: "Operations",
            body: "Confirmed work: guests, which supplier is fulfilling, and ticket delivery.",
            href: "/admin/operations",
          },
          {
            title: "Check-in",
            body: "On the door: pick the door day (Friday / Saturday / Sunday), then scan the ZK QR or search the name. The list only shows people due that day. A 3-day pass scans again the next morning — the same day it will say already in. The photo is the check. Undo a scan within 10 minutes if you tap the wrong person.",
            href: "/admin/check-in",
          },
          {
            title: "Finance",
            body: "Invoices and payment. Overdue sits here so it is hard to miss. Ready to send is booking forms waiting for an admin to email the client.",
            href: "/admin/finance",
          },
        ],
      },
      {
        type: "cards",
        title: "Admin",
        items: [
          {
            title: "Help",
            body: "This guide.",
            href: "/admin/help",
          },
          {
            title: "Settings",
            body: "Team logins, Xero, the website, and MCP keys for Grok Bot. Most people never need this.",
            href: "/admin/settings",
          },
        ],
      },
    ],
  },
  {
    id: "rules",
    nav: "Don’t mess this up",
    title: "Simple rules",
    summary: "A short list of habits that keep stock, clients, and invoices clean.",
    keywords: ["rules", "mistakes", "don't", "caution", "duplicate", "cancel", "delete", "website"],
    blocks: [
      {
        type: "p",
        text: "The system will block some dangerous actions. These rules catch the ones it cannot.",
      },
      {
        type: "doDont",
        do: [
          "Search for a company or contact before creating a new one.",
          "Double-check product, quantity, and price before saving a booking form.",
          "Use Deals for phone / WhatsApp / email sales.",
          "Ask before ticking Live on website — that publishes to zk-sports.com.",
          "Stop and ask if stock numbers look wrong, rather than typing a fix.",
        ],
        dont: [
          "Do not use Place order for a client who is not an approved portal agent.",
          "Do not delete a product that has already been sold. Hide it instead.",
          "Do not cancel a signed deal unless finance agrees. Cancelling in the CRM leaves the Xero invoice for finance to update.",
          "Do not run CRM Imports “to see what happens”.",
          "Do not create a second deal for the same booking if one already exists.",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        title: "After both signatures, the places are sold",
        text: "Even if the invoice is still unpaid, signed stock is taken from what we own. Changing quantity or product after that is a real stock move. If the form is still unsigned, you can void it and the 7-day hold is released.",
      },
      {
        type: "bullets",
        title: "Two different holds",
        items: [
          "Sales list → Place hold: for any client in Accounts. Lasts 7 days. Use this for offline holds.",
          "Portal → Holds: only for an approved trade-portal agent. Use this when an agent asks you to hold while they confirm with their client.",
        ],
      },
      {
        type: "bullets",
        title: "Sourced stock (we do not own it yet)",
        items: [
          "You can still create the deal and send a booking form. Mark the line as brokered and enter the supplier, buy price, and quote time if you already know them.",
          "The supplier quote must be from the last 24 hours before you hold stock or an admin sends the booking form.",
          "After both parties have signed, it appears on Negative stock list until we buy it. Our-stock sales with nothing purchased show the same way, with no supplier or quote yet.",
        ],
      },
    ],
  },
  {
    id: "sales",
    nav: "Selling",
    title: "Selling",
    summary: "Accounts, leads, deals, booking forms, and the pipeline.",
    keywords: ["deal", "deals", "account", "contact", "lead", "leads", "enquiry", "enquiries", "booking form", "sign", "pipeline", "price", "ready to send", "brochure", "guest guide", "pdf", "marketing", "meta", "facebook", "whatsapp", "follow-up", "demand", "conversion", "sales tracker", "templates"],
    blocks: [
      {
        type: "p",
        text: "A deal is the sale record. An order is created after both people have signed (offline) or after checkout (portal / website). You work from the deal either way.",
      },
      {
        type: "bullets",
        title: "Accounts and deals",
        items: [
          "Sales → Accounts is the directory of companies and people.",
          "New accounts and bulk uploads start as prospects. When they sign a booking or place an order, they become a Client. Enquiries is the early pipeline; Deals is booking forms onwards.",
          "A new person at a company that already buys from us is just a contact — not a new account.",
        ],
      },
      {
        type: "cards",
        title: "Start from the right place",
        items: [
          {
            title: "New offline client",
            body: "Accounts first (or create the company while you make the deal). Then Sales list → Create deal.",
            href: "/admin/leads",
          },
          {
            title: "They need time to decide",
            body: "Sales list → Place hold. Stock is held for 7 days, then it comes back unless you extend it.",
            href: "/admin/inventory/sales-list",
          },
          {
            title: "Approved agent wants you to book for them",
            body: "Portal → Place order. This is a real portal booking, not an offline deal.",
            href: "/admin/place-order",
          },
        ],
      },
      {
        type: "steps",
        title: "Create an offline deal",
        items: [
          "Open Sales list and click the product.",
          "Choose Create deal. Search for the company or a person — companies that start with what you typed appear first, and you can pick a contact in the same list. Only create a new account if it is not there.",
          "Add the contact, quantity, and sale price. You can add more than one product, including from different events. If the event or product is not in the list, create it on the enquiry — any non-F1 category, or a new product on an existing race, including F1. Duplicates are blocked. New rows stay off the portal until inventory publishes them.",
          "Optional: tick Reserve stock for 7 days if you need to lock places before the form goes out.",
          "Save, then open it from Sales → Enquiries. Create a booking form there. Sending it for approval, or sending it to the client, moves it to Deals.",
        ],
      },
      {
        type: "steps",
        title: "Send a product brochure",
        items: [
          "Open Sales list and click the product the client is interested in.",
          "If brochures are already attached, download White-label for agents or ZK branded to send with our contact page.",
          "If not, click Create brochures. It needs at least 3 unique photos, a short description, and 4 inclusions. Add a track map on the product if you want a circuit page. Standard Paddock Club or Champions Club copy can be filled from official programme details when the product name matches.",
          "White-label is what portal clients download. ZK branded is the same PDF plus a last page with our logo and Oliver's details. Portal clients cannot create brochures — only the ZK team can.",
          "If you change the photos or copy later, use Recreate brochures so both PDFs stay current.",
        ],
      },
      {
        type: "steps",
        title: "Send a guest guide",
        items: [
          "Open the product page. Next to the sales brochure, fill the Guest guide pages, then click Create guest guide.",
          "The cover matches the sales brochure. The other pages only use the copy you enter. Empty pages are skipped. It still needs at least 3 unique photos.",
          "Singapore Velocity Terrace can load the official stored copy. Leave [NAME] and [NUMBER] until you have the on-ground contact. The Discover web link and QR sit on the last page.",
          "Guest guides stay off the agent portal. Only the ZK team can create them, and agents cannot download them.",
          "If you change the guide copy later, save it and use Recreate guest guide.",
        ],
      },
      {
        type: "steps",
        title: "Booking form",
        items: [
          "The deal needs a company, a contact with an email, and at least one product.",
          "Create or edit the form on the enquiry, then save it. Saving does not move it to Deals, and stock is not held yet.",
          "Sales can send it for approval so Ollie and Michel are emailed. That moves the enquiry onto Deals. Only an admin can send it to the client — that send also moves it to Deals and holds stock for 7 days.",
          "The client signs first. Then an admin or finance countersigns.",
          "When both have signed, the order is created and the Xero invoice is sent. You do not raise the invoice by hand.",
          "If they have not signed after 7 days, the form expires, held stock is released, and the deal moves to Form Expired on Deals. You can void a form earlier if the deal is off.",
        ],
      },
      {
        type: "bullets",
        title: "Pipeline columns",
        items: [
          "Enquiries — New, In conversation, Sourcing, Sourced: send price, and Deciding.",
          "Ready to send — sent for approval, waiting for an admin to email the client.",
          "Booking form — form sent, waiting for the client or for ZK to sign.",
          "Form Expired — the unsigned form timed out. Send a new form or follow up; it does not go back to Enquiries.",
          "Awaiting payment — signed (or invoiced), money not in yet.",
          "Won — paid.",
          "Lost — closed lost or cancelled.",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        title: "Editing a deal",
        text: "You can fix company, contact, products, and prices while the deal is still open. After a booking form is sent, void the form before changing the commercial details. After an order exists, do not delete the deal.",
      },
      {
        type: "qa",
        items: [
          {
            q: "What is the difference between Accounts and Agents?",
            a: "Accounts is everyone we sell to (companies and people). Agents is only people with an approved trade-portal login.",
          },
          {
            q: "What is a lead versus a client?",
            a: "A lead is a company or person who has not booked yet. When they sign a booking or place an order, they become a client automatically.",
          },
          {
            q: "A portal or website booking appeared as a deal. Did I do something wrong?",
            a: "No. Every confirmed sale gets a deal so the team works from one list. The invoice is not created twice.",
          },
          {
            q: "Where do Facebook / Meta marketing leads go?",
            a: "They appear on Sales → Enquiries with source Marketing, the form notes, and the person's email and phone. They can get a three-stage email and WhatsApp follow-up until they reply or someone on the team takes over. Edit the messages in Marketing → Lead follow-up.",
          },
          {
            q: "Can I log an enquiry for an event we do not sell yet?",
            a: "Yes. On New enquiry, search first. If nothing matches, create the event (not Formula 1) and/or a product. The system blocks duplicates and keeps the new product off the portal and website. Booking forms and invoices work like any other product. Buy stock or mark the line as brokered before you send a booking form.",
          },
        ],
      },
    ],
  },
  {
    id: "sales-process",
    nav: "Sales process",
    title: "Sales process: from enquiry to booking",
    summary: "How every lead moves through the stages, what the CRM does for you, and what you need to do.",
    keywords: [
      "process",
      "stages",
      "funnel",
      "new",
      "in conversation",
      "sourcing",
      "sourced",
      "deciding",
      "price sent",
      "follow up",
      "follow-up",
      "reminder",
      "not interested",
      "call schedule",
      "call now",
      "digest",
      "marketing",
      "whatsapp",
      "automated messages",
    ],
    blocks: [
      {
        type: "p",
        text: "Every enquiry, from any source, moves through the same stages in the same order: New, In conversation, Sourcing and Sourced (only if we need to find stock), Deciding, then Booking. Leads only ever move forward. At any point a lead can close as Not interested, and it closes as Expired once the race has passed.",
      },
      {
        type: "callout",
        tone: "info",
        title: "Three rules",
        text: "1. Log everything: every call (answered or not), every price you send. If you don't log it, the CRM doesn't know it happened. 2. Whoever logs the first call owns the lead. 3. Let the CRM chase you: it emails you when something is due and the dashboard shows what's overdue.",
      },
      {
        type: "cards",
        title: "The stages",
        items: [
          {
            title: "1. New",
            body: "Nobody has spoken to them yet. Your job: call them and log what happened.",
            href: "/admin/enquiries?stage=new",
          },
          {
            title: "2. In conversation",
            body: "You've spoken on the phone, or they replied by WhatsApp or email. The lead moves here by itself. Your job: find out what they need, then send the price.",
            href: "/admin/enquiries?stage=contacted",
          },
          {
            title: "3. Sourcing (only if we don't hold the stock)",
            body: "Move the lead here within a day of speaking to them. Matt gets an email to find the stock.",
            href: "/admin/enquiries?stage=sourcing_required",
          },
          {
            title: "4. Sourced: send price",
            body: "Stock found. Sam gets an email to send the quote. Leads here never move on by themselves.",
            href: "/admin/enquiries?stage=sourcing_complete",
          },
          {
            title: "5. Deciding",
            body: "They have the price and are thinking it over. The CRM reminds you to check in (see below).",
            href: "/admin/enquiries?stage=follow_up",
          },
          {
            title: "6. Booking",
            body: "They said yes. Send the booking form and the lead moves to Deals: form sent, signed, invoiced, paid.",
            href: "/admin/deals",
          },
        ],
      },
      {
        type: "steps",
        title: "Getting a lead to Deciding",
        items: [
          "Once you've sent the price, open the enquiry and click Price sent: move to Deciding.",
          "If you forget, a lead in In conversation moves to Deciding by itself 24 hours after the first conversation (or once a callback you booked has passed).",
          "Leads in Sourcing or Sourced: send price wait for you to click Price sent.",
        ],
      },
      {
        type: "bullets",
        title: "Deciding: the follow-up reminders",
        items: [
          "Reminder 1: the day the lead reaches Deciding (between 9am and 8pm Dubai). Email: \"Still deciding: [name]\".",
          "Reminder 2: two days later at 10am.",
          "Reminder 3: four days later at 10am (day 7). This is the last reminder.",
          "Seven days after reminder 3, with no call or reply, the lead closes as Not interested and is marked Cold.",
          "Reminders go to the lead's owner. A marketing lead with no owner sends them to Sam and Oliver.",
          "If you speak to them or they reply, log it. The lead stays in Deciding and the reminders start again, with the next one a day later.",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        title: "Reminders are for us, not the client",
        text: "\"Still deciding\" emails only go to our team. They prompt you to check in by call, WhatsApp or email. The client receives nothing automatic while they're in Deciding.",
      },
      {
        type: "bullets",
        title: "Marketing leads only: call schedule",
        items: [
          "As soon as a marketing lead arrives, Sam and Oliver get a \"Call now\" email. The lead lands in New, unassigned.",
          "Call 1: 5 minutes after the lead comes in.",
          "Call 2: 3 hours later (kept between 9am and 8pm, the lead's local time).",
          "Call 3: the next day at 6pm.",
          "Call 4: two days later at 10am.",
          "Call 5: three days later at 2pm.",
          "If call 5 goes unanswered, the lead closes as Not interested. Any automated message still to come (usually message 3) still goes out. This only happens if nobody has ever spoken to them.",
          "Log each attempt as No answer, Voicemail left or Busy / declined so the next call gets scheduled.",
        ],
      },
      {
        type: "bullets",
        title: "Marketing leads only: what the client receives",
        items: [
          "Message 1 (email and WhatsApp), 5 minutes after the lead comes in: thanks for their interest, they can book on the page or reply with guest numbers and days, and we'll call shortly.",
          "Message 2, 24 hours later: we've tried to reach you, race weekend is getting close, reply with guest numbers and a good time to call.",
          "Message 3, 3 days after message 2: we'll close this off for now; reply and we'll pick it up straight away (WhatsApp: reply YES, or STOP).",
          "Messages 2 and 3 only send between 9am and 8pm in the lead's local time. Edit the wording in Marketing → Lead follow-up.",
          "The messages stop as soon as the lead replies, you log a call where you spoke to them, they book, or someone stops them on the enquiry.",
        ],
      },
      {
        type: "cards",
        title: "Emails the team receives",
        items: [
          { title: "Call now", body: "A marketing lead arrives. Goes to Sam and Oliver." },
          { title: "Reply alert", body: "A marketing lead replies. Goes to Sam and Oliver. The reply is in Sales → Inbox." },
          {
            title: "Daily digest",
            body: "9am every day, only if there's something to do: unclaimed leads, your calls today, In conversation next steps, Deciding follow-ups due, and Inbox messages waiting. Marketing leads.",
          },
          { title: "Sourcing required", body: "A lead moves to Sourcing. Goes to Matt." },
          { title: "Send the quote", body: "A lead moves to Sourced: send price. Goes to Sam." },
          { title: "Still deciding", body: "Days 1, 3 and 7 in Deciding. Goes to the lead's owner." },
        ],
      },
      {
        type: "steps",
        title: "Your daily routine",
        items: [
          "At 9am, read the digest email and open the Dashboard.",
          "Clear what's due: calls, Inbox replies, and the Deciding: follow-ups due list.",
          "Log as you go. When you've sent a price, click Price sent: move to Deciding.",
          "That's it. The CRM handles timing, reminders and closing old leads.",
        ],
      },
      {
        type: "qa",
        items: [
          {
            q: "Do the follow-up reminders go to the client?",
            a: "No. \"Still deciding\" reminders only go to our team, to prompt you to check in.",
          },
          {
            q: "Can a lead go backwards?",
            a: "Not by itself. Calls and replies never move a lead back. You can change a stage by hand on the enquiry to fix a mistake.",
          },
          {
            q: "A Deciding lead called back. What do I do?",
            a: "Log the call. The lead stays in Deciding and the reminders start again from a day later.",
          },
          {
            q: "A lead closed as Not interested but has got back in touch.",
            a: "Open the enquiry, move it back to In conversation by hand, and carry on.",
          },
          {
            q: "The lead needs stock we don't have.",
            a: "Move it to Sourcing straight after speaking to them. Otherwise it moves to Deciding on its own after 24 hours.",
          },
        ],
      },
    ],
  },
  {
    id: "marketing",
    nav: "Marketing",
    title: "Marketing",
    summary: "Season calendar, audiences, newsletters, Meta campaigns, and lead follow-up.",
    keywords: [
      "marketing",
      "newsletter",
      "calendar",
      "audience",
      "segment",
      "campaign",
      "unsubscribe",
      "abu dhabi",
      "follow-up",
      "templates",
      "meta",
    ],
    blocks: [
      {
        type: "p",
        text: "Marketing emails people who already gave us their details. One purpose per send. Jenny thanks booked guests from Operations. Marketing sells the next hold. Do not invent prices.",
      },
      {
        type: "cards",
        title: "Pages",
        items: [
          {
            title: "Calendar",
            body: "Due this week, then the next six weeks. Post-event after each GP, one season-open before the opener, then race pushes in order. Ops thank-you is read-only in Operations.",
            href: "/admin/marketing/calendar",
          },
          {
            title: "Campaigns",
            body: "Meta lead funnel: replies, calls, bookings.",
            href: "/admin/marketing/campaigns",
          },
          {
            title: "Audiences",
            body: "Open a saved group to see everyone, edit filters, and add or remove people. Live groups auto-add new matches; removals and opt-outs stay out.",
            href: "/admin/marketing/audiences",
          },
          {
            title: "Newsletters",
            body: "Write, send a test to yourself, then press Start sending. Stop pauses it; Resume carries on. Judge bookings, then enquiries, then clicks. Opens are inflated.",
            href: "/admin/marketing/newsletters",
          },
          {
            title: "Lead follow-up",
            body: "The three-stage Meta email and WhatsApp sequence. Website and manual enquiries stay off it.",
            href: "/admin/marketing/follow-up",
          },
        ],
      },
      {
        type: "bullets",
        title: "Cadence",
        items: [
          "Jenny thanks booked guests from Operations on race day.",
          "Day +3: enquired, did not book. Day +14: booked guests — next-year hold.",
          "One season-open send 90 days before the next opener (Australia first). Do not invent prices.",
          "Race pushes open about 10 weeks out, in race order, spaced so the slate is not spammy.",
          "Paste a real early-bird line in the offer block when you have it. Leave it blank otherwise.",
        ],
      },
    ],
  },
  {
    id: "assistant",
    nav: "Inbox",
    title: "Inbox",
    summary: "WhatsApp and email in one place, with optional assistant drafts from the CRM.",
    keywords: [
      "assistant",
      "whatsapp",
      "email",
      "ai",
      "inbox",
      "auto-send",
      "knowledge",
      "faq",
      "brochure",
      "replies",
      "outlook",
      "power automate",
      "notify",
      "mcp",
      "grok",
    ],
    blocks: [
      {
        type: "p",
        text: "Sales → Inbox is the inbox for client WhatsApp and business email. Sent marketing follow-ups show in the thread. The assistant can look up live stock, product copy, FAQs, and the client’s CRM history. It sends only when it is sure. If it is not sure, it drafts a reply and emails the team.",
      },
      {
        type: "steps",
        title: "Get email replies into Inbox",
        items: [
          "Add ASSISTANT_EMAIL_WEBHOOK_SECRET in Vercel if it is not there yet.",
          "In Power Automate, create “When a new email arrives (V3)” on the sales@ inbox.",
          "Add an HTTP POST to https://zk-sports.trade/api/webhooks/assistant-email with header x-webhook-secret and a JSON body of from, subject, and text (the email body).",
          "Save the flow. Do not change zk-sports.com DNS. Reply to a sequence email from a personal inbox and check Sales → Inbox.",
        ],
      },
      {
        type: "steps",
        title: "Before you turn auto-send on",
        items: [
          "Open Knowledge checklist and fill missing descriptions, inclusions, photos, FAQs, and brochures on products you still sell.",
          "Put WhatsApp numbers on CRM contacts so inbound chats match the right client.",
          "Keep the sales policy article in Knowledge. Add a few real replies so it sounds like you.",
          "Leave Auto-send off until drafts look right. The kill switch stores inbound and sends nothing.",
        ],
      },
      {
        type: "doDont",
        do: [
          "Send or edit drafts from the inbox. Edited sends are saved as style examples.",
          "Tap Save this Q&A when a human answer should be reused. Product questions go on that product’s FAQ list.",
          "Prepare a booking form from the inbox when a deal is agreed. An admin still sends it, the same way Chelley works today.",
        ],
        dont: [
          "Do not let it invent prices, inclusions, or on-ground contacts.",
          "Do not expect it to reply on extra personal WhatsApp numbers until those numbers are on Cloud API.",
          "Do not auto-send booking forms, invoices, or stock holds.",
        ],
      },
      {
        type: "qa",
        items: [
          {
            q: "Where do WhatsApp messages go?",
            a: "Sales → Inbox. That is the assistant inbox. Sent follow-ups and customer replies show in the same WhatsApp thread. You can send another WhatsApp from there even if they have not replied yet. If they have not written back in 24 hours, WhatsApp may refuse a typed message — send it from the phone or wait until they reply. The notify list also gets an email when they reply and a person needs to answer.",
          },
          {
            q: "Can it send a booking form?",
            a: "It can prepare the draft and notify admins. Only an admin can email the form to the client. Portal clients should book on the portal instead.",
          },
          {
            q: "How do I draft a reply on an existing enquiry?",
            a: "Open the enquiry and use Open messages, or Sales → Inbox. That opens the thread even if they have not replied yet.",
          },
          {
            q: "Will I get an email when someone replies on WhatsApp?",
            a: "Yes. The addresses in Inbox → Assistant settings get a short email with their message and a link to reply in Inbox. Replies a few minutes apart on the same thread only send one email. When the sales assistant can answer on its own later, that email will only go out if it needs help.",
          },
          {
            q: "Do email replies come into Inbox?",
            a: "Yes, once the one-time Outlook Power Automate flow is on. Replies to sales@ from someone we already emailed, or a unique CRM contact, land in the same email thread. You reply from Inbox. Random sales@ mail stays in Outlook only.",
          },
          {
            q: "How do I connect Grok Bot to the CRM?",
            a: "An admin opens Settings → MCP keys, creates a named sales-agent key, and pastes it into Grok as a Bearer token for https://zk-sports.trade/mcp. The bot can look up stock and contacts, draft deals, and send a booking form to directors. It cannot send the form to the client, countersign, or delete anything.",
          },
        ],
      },
    ],
  },
  {
    id: "inventory",
    nav: "Stock",
    title: "Stock",
    summary: "What we can sell, what we have bought, and what we still need to buy.",
    keywords: [
      "stock",
      "inventory",
      "available",
      "bought",
      "sold",
      "hold",
      "purchase",
      "supplier",
      "negative",
      "product",
      "event",
    ],
    blocks: [
      {
        type: "p",
        text: "One product can be bought from several suppliers. The customer still sees one package. Available is roughly: bought, minus sold, minus holds.",
      },
      {
        type: "cards",
        title: "The numbers you will see",
        items: [
          { title: "Bought", body: "Places we have recorded as purchased from suppliers." },
          { title: "Available", body: "Places we can still sell on the portal, website, or a new deal." },
          { title: "Reserved / Held", body: "Temporary. A hold or an unsigned booking form. Comes back if it expires." },
          { title: "Committed / Sold", body: "Signed or booked. These places are no longer for sale." },
        ],
      },
      {
        type: "steps",
        title: "Add stock we have bought",
        items: [
          "Open Manage inventory, click the product, then Add stock — or create a purchase order.",
          "Enter supplier, quantity, and unit cost. This is what profit reporting uses, so the cost matters.",
          "Available should go up. If it does not, refresh and check you added it to the right product and year.",
        ],
      },
      {
        type: "steps",
        title: "Put a product on sale",
        items: [
          "Create the Event if it does not exist (include the year, for example 2026).",
          "Create the product under that event with name, price, and description.",
          "Add purchased stock so Available is not zero.",
          "Tick Live on agent portal if trade partners should see it.",
          "Tick Live on website only if it should appear on zk-sports.com. Ask first if you are unsure.",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        title: "Negative stock is a to-do, not a selling figure",
        text: "If we sold places we have not bought, they show on Negative stock list. They do not appear as available on the portal or website. Buy the stock (purchase order) and the shortage should clear.",
      },
      {
        type: "qa",
        items: [
          {
            q: "Can I sell Friday-only or two-day from a three-day allocation?",
            a: "Yes, where we have set the product up that way. Those options share the same physical stock. You do not create a second pile of tickets.",
          },
          {
            q: "I reduced a purchase and it would not save.",
            a: "You cannot take purchased quantity below what is already sold or held. Release or reassign those places first.",
          },
        ],
      },
    ],
  },
  {
    id: "portal",
    nav: "Trade portal",
    title: "Trade portal",
    summary: "Approvals, agent bookings, and portal holds.",
    keywords: [
      "agent",
      "portal",
      "pending",
      "paddock",
      "place order",
      "approve",
      "user",
      "registration",
      "authorised",
      "authorized",
      "tier",
    ],
    blocks: [
      {
        type: "p",
        text: "The trade portal is what approved partners see. They browse packages, check out, and get a Xero invoice. Checkout terms count as the booking form — they do not sign a separate ZK form.",
      },
      {
        type: "steps",
        title: "Approve a new portal user",
        items: [
          "Open Portal → Pending users.",
          "Only approve people you recognise as a real trade partner.",
          "Once approved, they appear under Agents and can log in.",
        ],
      },
      {
        type: "steps",
        title: "Promote an authorised Paddock Club agent",
        items: [
          "Open Portal → Agents.",
          "Only promote official authorised F1 Paddock Club partners — typically around ten accounts.",
          "Set Level to Authorised. They skip the Paddock request and checkout immediately, like other packages.",
          "Move them back to Standard if that privilege should stop. Existing bookings stay in place.",
        ],
      },
      {
        type: "bullets",
        title: "Paddock requests",
        items: [
          "Standard agents cannot book Paddock Club instantly. They submit a request instead.",
          "You approve or reject it. Approving creates the booking and emails the agent.",
          "If more than one supplier can cover the party, pick the one you want before you approve.",
          "Authorised agents do not appear in this queue for new Paddock sales — they book directly.",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        title: "Place order is a real booking",
        text: "Portal → Place order books as that agent. Stock comes off and an invoice is created, same as if they checked out. Use Deals if the client is not booking through the portal.",
      },
      {
        type: "qa",
        items: [
          {
            q: "An agent asked me to hold stock.",
            a: "Use Portal → Holds and pick that agent. For someone who is not a portal user, use Sales list → Place hold instead.",
          },
        ],
      },
    ],
  },
  {
    id: "after-sale",
    nav: "After the sale",
    title: "After the sale",
    summary: "Guests, suppliers, delivery, invoices, and payment.",
    keywords: ["operations", "finance", "invoice", "xero", "payment", "overdue", "guests", "delivery", "tickets", "check-in", "qr", "calendar", "thank-you"],
    blocks: [
      {
        type: "p",
        text: "Once a deal is signed (or a portal / website booking is confirmed), Operations and Finance take over. Sales can still open the deal to see what happened.",
      },
      {
        type: "cards",
        title: "Operations",
        items: [
          {
            title: "Queue",
            body: "Signed bookings by next step: guests, tickets, seats, then thank-you for direct clients. ZK digital skips supplier inbound.",
            href: "/admin/operations",
          },
          {
            title: "Guest form",
            body: "Send the guest details form from the booking board, or open Manage guests to type names and add headshots yourself. You can see if a photo is already on file and replace it. Names and headshots land here and on the product Guest list.",
          },
          {
            title: "Tickets",
            body: "On the booking board, issue ZK passes, email them from Jenny on the connected zk-sports.trade mailbox, or receive and assign physical serials. Issue tickets before allocating seats. For a last-minute extra with no guest row, open the product Guest list and Create walk-up ticket. ZK digital skips supplier inbound. A successful digital send marks delivered.",
          },
          {
            title: "Proof of delivery",
            body: "Digital ZK tickets no longer need a screenshot. Use proof only for supplier-handled or one-off cases.",
          },
          {
            title: "Calendar",
            body: "Month view of race weekends, guest deadlines, collections, and internal tasks you add. Staff can add or amend dates without a second guest list.",
            href: "/admin/operations?tab=calendar",
          },
          {
            title: "Email templates",
            body: "Company defaults for guest requests, delivery emails, and the post-event thank-you. Staff can still tweak one send.",
            href: "/admin/operations?tab=templates",
          },
        ],
      },
      {
        type: "cards",
        title: "Finance",
        items: [
          {
            title: "Awaiting payment",
            body: "Invoice exists, money not in. Reminders go out automatically.",
            href: "/admin/finance",
          },
          {
            title: "Overdue",
            body: "Still unpaid past the due date. Chase from here. Do not ignore this list.",
          },
          {
            title: "Paid",
            body: "Usually updates on its own when Xero receives payment. You can mark paid only if you know the money is in.",
          },
        ],
      },
      {
        type: "callout",
        tone: "warn",
        title: "Cancelling after an invoice exists",
        text: "This cancels the order and puts stock back. The Xero invoice is left as it is so finance can update it in Xero. Only finance or an admin should cancel, and only with a reason. If the event is close, ask before you touch it.",
      },
      {
        type: "qa",
        items: [
          {
            q: "The invoice did not appear.",
            a: "Open the deal and check the finance panel. If signing only just finished, wait a minute and refresh. If it still fails, an admin can retry from the deal. Do not create a second invoice in Xero by hand.",
          },
          {
            q: "This sale was billed on the old system.",
            a: "Imported won deals may have no portal order. Finance or an admin can create a Xero invoice from the deal for accounts. That invoice is not emailed to the client.",
          },
        ],
      },
    ],
  },
  {
    id: "questions",
    nav: "Common questions",
    title: "Common questions",
    summary: "Short answers to the things people usually ask.",
    keywords: ["faq", "help", "why", "how", "password", "login", "error", "stock wrong", "brochure", "guest guide"],
    blocks: [
      {
        type: "qa",
        items: [
          {
            q: "I cannot see a page that is in this guide.",
            a: "Your login has a role: Sales, Finance, or Admin. Finance cannot change Settings or integrations. Sales cannot either. If you need access, ask an admin.",
          },
          {
            q: "Where do I change my password?",
            a: "Ask an admin. They can set a new password in Settings → Team. Do not share logins.",
          },
          {
            q: "The client has not signed.",
            a: "If the form is still in Ready to send, it was sent for approval and an admin still needs to email it. If it has already gone out, ask an admin to resend it. After 7 days the form expires, held stock comes back, and the deal stays on Deals under Form Expired. You can void it sooner if the deal is dead.",
          },
          {
            q: "How do I make a brochure for a product?",
            a: "Sales list → click the product → Create brochures. It needs at least 3 unique photos, a short description, and 4 inclusions on the product. Add a track map if you want a circuit page. That makes a white-label PDF for agents and a ZK branded PDF with our contact page. Portal clients only see the white-label file. If brochures are already attached, download White-label or ZK branded, or recreate them after you change the listing.",
          },
          {
            q: "How do I make a guest guide for a product?",
            a: "Open the product page and use Guest guide, next to the sales brochure. Fill the pages, then Create guest guide. It needs at least 3 unique photos and copy on at least three pages, including Welcome. Singapore Velocity Terrace can load the official stored copy. Only the ZK team can generate it. Guest guides are not shown on the agent portal.",
          },
          {
            q: "How do we check guests in?",
            a: "Operations → Check-in on your phone. Pick the event and the door day, scan the QR or search the name, and match the headshot. The list is filtered to that day so a 400-guest weekend is not one giant list. A 3-day ticket is meant to scan again the next day. If someone lost their phone, check them in from the name list. Void and reissue from the booking if the ticket itself is wrong.",
          },
          {
            q: "How do I issue a last-minute ticket with no guest details?",
            a: "Open the product → Guest list → Create walk-up ticket. You can leave the name blank, copy the link, or type an email. It is a real ZK pass for our door, not an official F1 ticket. Void it from the same list if it is not used.",
          },
          {
            q: "How do I add a guest headshot?",
            a: "Open Manage guests on the deal, the operations board, or the product Guest list. Each person has a Headshot box: you can see the photo if one is already there, or tap Add headshot, then Save guests. Guests can also upload on the guest details form.",
          },
          {
            q: "Available stock looks too low / too high.",
            a: "Check Sales list for holds, then Deals for signed sales, then Purchase orders for what we actually bought. Do not type a new total over the top. If it still looks wrong, ask before changing anything.",
          },
          {
            q: "I created the same company twice.",
            a: "Stop using the duplicate. Open the original Account and work from there. Ask an admin if you need the extra record cleaned up — do not keep selling on both.",
          },
          {
            q: "Can I change price after the form is sent?",
            a: "Void the unsigned form first, edit the deal, save a new form, then ask an admin to send it. Do not edit a signed document.",
          },
          {
            q: "I prepared a booking form but cannot send it.",
            a: "Only an admin can send it to the client. Use Send for approval so Ollie and Michel get an email. That moves the enquiry onto Deals, in Ready to send, until they send it.",
          },
          {
            q: "What currency are we in?",
            a: "CRM stats stay in USD. A deal can be invoiced in AED, GBP, or EUR; the booking form and Xero invoice then show that currency, and the CRM stores the locked USD conversion for revenue. AED uses the official 3.6725 peg; GBP and EUR use the ECB rate locked on the deal. Abu Dhabi uses the existing 5% tax-inclusive setup; other events are 0% VAT.",
          },
          {
            q: "Something in Settings or Integrations looks disconnected.",
            a: "Leave it. Ask Matt or an admin. Reconnecting Xero or the website in the wrong way can stop invoices or listings.",
          },
        ],
      },
      {
        type: "callout",
        tone: "info",
        title: "Still stuck?",
        text: "Ask in the team chat before you click anything irreversible. For a login issue, email matt@zk-sports.com.",
      },
    ],
  },
]

export const DEFAULT_HELP_TOPIC: HelpTopicId = "start"

export function isHelpTopicId(value: string): value is HelpTopicId {
  return (HELP_TOPIC_IDS as readonly string[]).includes(value)
}

function blockSearchText(block: HelpBlock): string {
  switch (block.type) {
    case "p":
      return block.text
    case "steps":
    case "bullets":
      return [block.title, ...block.items].filter(Boolean).join(" ")
    case "cards":
      return [
        block.title,
        ...block.items.flatMap((item) => [item.title, item.body]),
      ]
        .filter(Boolean)
        .join(" ")
    case "doDont":
      return [...block.do, ...block.dont].join(" ")
    case "callout":
      return `${block.title} ${block.text}`
    case "roles":
      return block.items.flatMap((item) => [item.role, ...item.items]).join(" ")
    case "qa":
      return block.items.flatMap((item) => [item.q, item.a]).join(" ")
  }
}

export function topicSearchText(topic: HelpTopic): string {
  return [
    topic.nav,
    topic.title,
    topic.summary,
    ...topic.keywords,
    ...topic.blocks.map(blockSearchText),
  ]
    .join(" ")
    .toLowerCase()
}

export type HelpQuestionHit = {
  topicId: HelpTopicId
  topicTitle: string
  q: string
  a: string
}

export function searchHelp(query: string): {
  topics: HelpTopic[]
  questions: HelpQuestionHit[]
} {
  const needle = query.trim().toLowerCase()
  if (!needle) return { topics: HELP_TOPICS, questions: [] }

  const topics = HELP_TOPICS.filter((topic) => topicSearchText(topic).includes(needle))
  const questions: HelpQuestionHit[] = []
  for (const topic of HELP_TOPICS) {
    for (const block of topic.blocks) {
      if (block.type !== "qa") continue
      for (const item of block.items) {
        if (`${item.q} ${item.a}`.toLowerCase().includes(needle)) {
          questions.push({
            topicId: topic.id,
            topicTitle: topic.title,
            q: item.q,
            a: item.a,
          })
        }
      }
    }
  }
  return { topics, questions }
}
