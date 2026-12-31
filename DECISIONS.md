# Decisions

Every product and design decision, one line each, with why: enough to rebuild Suplika from scratch. Details live in
[the design](openspec/changes/rewrite-in-typescript-with-remult/design.md); the department's process and constraints in
[README.md](README.md) and [docs/process.md](docs/process.md). Ideas not yet built are under «Planned».

## Product

- **Suplika is to become the department's daily front for appeals, with DocNet behind it** (2026-12-26; replaces «the
  UI is read-only»). Staff should do most of their work without opening DocNet, so every action is possible both in
  the UI and in the chat: some prefer forms, and the UI is where a person checks the AI's work. At its core Suplika
  is still a set of actions over DocNet (an MCP server to DocNet later): reads through a cache, additions DocNet lacks
  (OCR text, workload, search), and writes to DocNet on confirmation.
- **One server action per change, two ways to reach it:** a UI form and a chat tool call the same action, with the
  same plan, preview, confirmation and checks (`DocnetActions`; `DocnetController` for screens). The chat is a faster
  way to fill the form, not a separate path. Registering is the first with both.
- **Writes go straight to DocNet, never to Suplika's copy** (write-around, not write-through): an action writes to
  DocNet, reads the appeal back and stores what DocNet holds; the copy is never patched with what was sent, so it
  never holds a value DocNet doesn't. Nothing is kept locally waiting to be sent (no local drafts or reassignments),
  so there is nothing to reconcile, and DocNet's own rules (numbers, marks, filled-in fields) show as DocNet applied
  them. Writing needs DocNet to be reachable; when it is not, the action fails and nothing is queued. A failed
  read-back leaves the copy stale until the next refresh.
- **Suplika's database is DocNet's cache plus Suplika's own data:** DocNet's records are written only by reading from
  DocNet; OCR text and corrections, conversations, plans and the like are Suplika's and are written locally.
- **Suplika works beside Megapolis.DocNet, which stays the system of record.** It reads from DocNet freely and writes
  to it only after a person confirms a preview of exactly what will be sent, and only when `SUPLIKA_DOCNET_WRITES`
  allows.
- **Signing stays in DocNet for now.** Suplika creates unsigned drafts in DocNet; the head signs there with a qualified
  e-signature (КЕП). Signing in Suplika is planned (see «Planned»).
- **Suplika's database is test data during the prototype** (2026-12-24), so it may be sent to Gemini. Revisit before
  real appeals arrive; the README's personal-data rule still holds for real data.

## Stack

- **TypeScript end to end:** Node, Express, Remult over PostgreSQL, React with Vite, shadcn/ui and Tailwind, TanStack
  Table, the AI SDK. It replaced a Go prototype (archived) to build screens and data together faster.
- **The schema comes from the entities** (Remult's ensureSchema); no migrations while prototyping.
- **Prototype first:** no new tests; ESLint and tsc must pass.
- **Libraries take all configuration as parameters;** only entry points read the environment.
- **Secrets only in uncommitted `.env.local`;** the Gemini key as a 1Password reference the Makefile resolves.

## DocNet

- **Read through UnityBase's `/ubql` with the integration account (UBIP).** The documented API cannot list documents.
- **Read appeals through `doc_appldoc`, never `doc_document`:** only the type entity applies access rights.
- **`in` conditions go a hundred IDs at a time;** DocNet answers HTTP 500 to a few hundred.
- **Resolutions can be written only through undocumented methods** (`createResolutionProjects`, the `sign` event), which
  a DocNet update may change.
- **A draft resolution is created the way DocNet's batch window does it** (tested on a test appeal, 2026-12-26): a
  temporary resolution holds the executors (each a post: staff unit plus the person's place on it), and
  `createResolutionProjects` makes the unsigned draft from it and removes the temporary one. The signer is whoever
  considers the appeal; the maker, the integration account's post. DocNet drops the responsible mark, so it is set
  again afterwards. All writes live in one class (`DocnetWriter`), apart from the reading client.
- **Every write is planned, and refuses to overwrite what changed since** (2026-12-26), like Terraform's saved plan,
  not its reconciliation: Suplika keeps no desired state to re-apply. When a change is proposed, the appeal is
  refreshed from DocNet and the plan stores what DocNet holds in exactly the fields the change will set (for a draft
  resolution, the appeal's resolutions); the card shows that state. Confirmed, the write takes DocNet's lock, reads
  those fields again, and refuses if any differ, naming them; otherwise it updates with the modification time just
  read, so DocNet's own optimistic check covers the rest. Comparing only the fields written lets unrelated edits pass
  and does not depend on `mi_modifyDate`'s one-second precision. Whatever the outcome, the appeal is refreshed after.
  Plans are stored in the database (`write_plans`), by the assistant's tool call ID.
- **Registering is DocNet's workflow event `register`** (`wf_statechart.dispatchSMEvent`), as DocNet's card does it:
  DocNet gives the journal's next number and moves the appeal from NEW to ONCONSIDERATION (4,764 of the last 5,000
  appeals; 234 more took `manualRegister`, with a number typed in). The plan holds the state, citizen, type, group,
  main question and «Короткий зміст»: registering is refused if any changed since the person saw them. It is the
  first write with a button on the appeal page as well as a chat tool, both through the same planned action
  (`DocnetController`, `DocnetActions`).
- **A classification is written as DocNet's appeal card does it:** group and main question by code, the question
  checked to belong to the group, the main question replacing the previous one in the appeal's list of questions
  (`docThemeManyID`), «Короткий зміст» only when given. The appeal is locked (`Temp`) for the update, so a card open
  in DocNet makes the write fail rather than be overwritten.
- **A citizen is linked to an appeal as DocNet's card does it** when a citizen is picked: name, sex, category, social
  status, place of work, region and classification from the person's card (`cdn_person`); address and contacts from
  their latest other appeal, else from their address record; the repeat mark and previous appeal from DocNet's own
  `getPreviousAppealData`, only before the appeal is reviewed. A category or social status from the appeal's text may
  replace the card's.
- **Writes copy the request DocNet's own form sends, field for field** (2026-12-26): DocNet answers anything its code
  did not expect with a bare «HTTP Error 500 - Internal Server Error #<time>» and keeps the cause in its server log, so
  a write is built from the form's request, not from the domain. Creating an outgoing document taught this:
	- **The insert must ask back the fields the form asks back** (`fieldList`, 75 of them, such as
	  `docKindID.createType` and `makeExecutorID.staffUnitID`): DocNet's save handlers read them, and with only `ID` the
	  insert fails with the 500 whatever its values. Found by replaying the form's insert and Suplika's from a signed-in
	  browser session, changing one part at a time.
	- **It also sends what the form does:** the workflow state `mi_wfState: 'NEW'`, `linkType: 'toDocument'`, the signer
	  (`signerID`), flags as booleans, and none of the fields the form leaves out.
	- **The file is uploaded under an ASCII name** (`<ID>.pdf`), which DocNet stores it by, and the letter's own name
	  goes in `origName`, as in every letter DocNet holds.
	- **How to find such a cause:** record what Suplika sends (the writer's requests go to `docnet-writes.log.local`),
	  save the same document in DocNet's form in a browser and read its request, then replay both from the browser
	  session (`$App.connection`) until one change makes the difference. Failed inserts leave nothing behind; successful
	  replays are real documents to delete.

## Data

- **Suplika's IDs are UUIDv7; DocNet's IDs stay on the server,** never in the API.
- **One row per DocNet record, enforced by a unique index on its DocNet ID** (2026-12-26): Remult's upsert finds, then
  inserts, so two imports at once both insert; the classifier was stored twice that way. Refreshes of the classifier and
  of providers that start while one runs share it.
- **New appeals come with one button, without choosing** (2026-12-26; replaces a dialog listing a period's appeals to
  tick, too hard to follow for the department's staff). It stores the appeals DocNet shows that Suplika lacks, among
  those modified since 10 minutes before where the last fetch reached; before the first, the last 30 days. Where it
  reached is the latest modification time it read, by DocNet's clock, so the two clocks need not agree, and is kept
  on its own (`sync_marks`), as refreshing an appeal moves the appeal's time. The overlap catches records whose
  transaction committed after their time; stored appeals are left as they are, since showing them refreshes them.
- **Opening a page reads what it shows from DocNet again, in the background** (2026-12-26): the appeal page its appeal,
  a list its visible page of rows, a citizen's or executor's page them and their appeals, the classifier page the
  classifier. The page shows Suplika's copy at once and reloads it when the refresh brought anything; a failure keeps
  the copy quietly. Anything read from DocNet in the last 60 seconds is not read again, so moving between pages does
  not repeat requests. The explicit refresh buttons stay. Production's DocNet may be slower than the test server; if
  refreshing on open is too slow there, it becomes a setting in Suplika's administration.
- **«Оновити з DocNet» re-reads chosen appeals whatever their modification time,** because resolution changes do not
  change the appeal's (60 of 100 appeals, 2026-12-24).
- **Scans are fetched when first viewed** and stored once per MD5, shared by appeals.
- **Citizens come with their appeals or from a name search.** Reassigning a citizen in Suplika's own records was
  removed, since changes go to DocNet; an older reassignment still stored is kept across imports.
- **No resolution templates in Suplika for now:** the department's 15 templates are mostly per executor and only fill
  in fields. Defaults are hard-coded from them: «Прошу опрацювати встановленим порядком», 14 calendar days; the
  assistant writes other values on request.
- **DocNet's classifier of appeals' questions is copied into Suplika whole** (2026-12-26): groups (`doc_themegroup`) and
  the questions DocNet offers for appeals (`doc_theme`), each question's subtopics kept as DocNet's text, one per line.
  It is small (30 groups, 49 questions), so one refresh reads it all and makes Suplika's copy equal DocNet's.
- **Appeals bring their classification:** the group (`applTheme`), «Основне питання» (`docThemeID`), all its
  questions (`docThemeManyID`) and «Короткий зміст» (`shortText`). Suplika keeps DocNet's IDs and shows names from its
  copy of the classifier, on the appeal page and as columns of the appeals list.
- **Appeals also bring the citizen's «Категорія», «Соціальний стан» and the repeat mark** by name. These are the
  appeal's own copies, filled from the citizen's card when the citizen is picked; DocNet has no family or material
  status as such, «Категорія» holds those (such as «Багатодітна сім'я»). Every appeal since 2024 has both.
- **Citizens the assistant finds in DocNet are stored in Suplika** like imported ones, so it refers to them by
  Suplika's ID; DocNet's IDs stay on the server.
- **An appeal's requests to providers are read with it, like its resolutions** (2026-12-26): the outgoing documents of
  kind «Запит до операторів ЗВГ» linked to the appeal, replaced on every read of the appeal, since they change without
  changing it; their letters are fetched from DocNet when opened, not stored.
- **Providers are a copy of DocNet's organizations the department has sent requests to** (2026-12-26): 197 organizations
  received the 12,442 addressees of all «Запит до операторів ЗВГ» (kind `02out_zvg`), the top four 10,655, so Suplika
  holds them with their request counts (one read of about 3 seconds), refreshed when the request page opens, and lists
  the most written-to first. Any other comes from DocNet's directory (`cdn_organization`, 12,144 entries) by name or
  ЄДРПОУ and is stored when found. DocNet holds no contacts for them: a request goes out through СЕВ ОВВ to the
  organization chosen as addressee (93% of requests), otherwise by post.
- **An entry DocNet deleted is removed from Suplika's copy on the next refresh,** while nothing in Suplika refers to
  it. DocNet deletes softly (`mi_deleteDate`) and hides deleted entries: 40 groups of an earlier edition were deleted in
  2018 and replaced under the same codes. Retired questions were instead kept with «-» before the code. A refresh that
  gets an empty list changes nothing, since DocNet answers an empty list when access is lost. Once appeals refer to
  questions, deleted entries are to be kept and marked instead, so older appeals still show theirs.
- **Workload is an executor's stored appeals not yet closed,** for the assistant to weigh with who executed the
  citizen's earlier appeals.
- **An executor is a person (`org_employee`), not a position,** so their appeals stay together across positions. The
  appeal's executor is DocNet's fact executor, else the one its resolution makes responsible.
- **Each appeal shows who has it on consideration** (2026-12-26), from its main consideration task: the person who
  considered it, else the person it was sent to, else (before it is sent) the post it will go to. Linked to Suplika's
  executors like the appeal's executor.
- **A resolution exists only with its appeal:** imported and refreshed with it, its whole tree replaced each time,
  deleted with it. Delegations hang under the executor entry they come from.
- **Normalized references:** resolution executors point at Suplika's executors (everyone a resolution names is
  imported); only a unit without a person keeps DocNet's caption.
- **Deleting in Suplika never touches DocNet** and only unlinks references: appeals keep the executor's name, and the
  next import links them back.
- **Documents are read only when someone asks,** on the appeal page or in the chat, optionally with instructions (a part
  to focus on, a form to give); the reading and its instructions are stored, and reading again replaces it. The
  assistant may not replace a person's correction; the page asks first.
- **OCR output and human corrections are stored apart** (per scan and model; per scan), so a correction survives a new
  reading.

## Screens

- **A DocNet sign-in before any page, checking nothing for the demo** (2026-12-31): the person enters their DocNet
  login and password; the browser keeps only the login, shown in the sidebar's footer with «Вийти», and drops the
  password. Checking it against DocNet and keeping it safely wait for the access model (see «Planned»).
- **One table for every list of stored entities** (`EntityTable`): server-side search and paging, a column chooser,
  row selection, deletion with a confirmation, and actions on the selected rows. Import dialogs list DocNet's records
  and use the plain table.
- **Search and filters run on the server** and live in the address (`?q=`), since lists will be large.
- **Column filters sit in the column headers:** a funnel opens the column's values with counts, empty values included
  (such as appeals without an executor); a filled funnel marks a filtered column.
- **Small icon buttons with tooltips,** no long labels.
- **People appear as avatars:** initials on a colour fixed per person (no photos), the full name in a tooltip, a click
  opening their page; with the name beside it where there is room.
- **Direction is explicit in words:** «з DocNet» reads, «в DocNet» writes; no «синхронізувати». Toolbar buttons that
  read from DocNet show the refresh arrows (an up arrow will mark writes); the button importing ticked rows, a down
  arrow.
- **One DocNet button on a table of appeals:** with nothing selected it fetches new appeals; with rows selected it
  refreshes them from DocNet. It turns while the page refreshes what it shows.
- **Appeal page:** the document on the left (scan, text or both side by side) and the appeal on the right, with a handle
  between them to share the width, remembered across visits. The appeal is in tabs (2026-12-26): «Загальне» (the
  details), «Резолюції», «Запити», so each has the column's height instead of being stacked; the address can name the
  tab (`?tab=requests`, where the request page returns). The tabs and the appeal's actions (refresh from DocNet,
  register) are one row, level with the document's view toggle. Scan and text shown together are always side by side,
  never one under the other, which defeats comparing them: the document side is then at least 760 px wide and the
  appeal's column gives way.
- **Resolutions in tables:** one row per appeal, a summary cell that opens the tree in a side panel beside the list,
  not a modal; the same tree on the appeal page.
- **Sidebar:** administration (executors, the classifier) grouped at the bottom and folded under its title unless
  its page is open (2026-12-26), as staff rarely need it; collapsed to icons, the sidebar shows all and its logo is «С».
- **DocNet buttons name the action, not what it acts on** (2026-12-26): «Створити в DocNet», «Оновити з DocNet»,
  «Імпорт з DocNet»; the page says what, and naming it again confused. Confirmation dialogs still say what they write.
- **DocNet buttons look alike** (2026-12-26): outline icon buttons on every page, refreshing, importing, registering
  or creating, not primary on lists and outline on details.
- **The appeal's citizen can be changed from the appeal page** (2026-12-26): a dialog searches DocNet's register as
  one types (with birth date, address and appeal count, to tell namesakes apart); picking a person plans the change and
  shows who replaces whom; confirming writes it as the assistant's `set_appeal_citizen_in_docnet` does.
- **An appeal's requests are a table in its «Запити» tab** (2026-12-26), since there may be several: number
  (registration, or the draft's), date, addressee, state, how sent, and the letter; «Новий запит» opens the request
  page.
- **A request to a provider is drafted on a page of its own per appeal** (2026-12-26; a dialog over the appeal for a
  while, but a modal dialog covers and locks the assistant, which should stay usable beside the work): the department's
  standard letter filled from the appeal (citizen, incoming number and date, reply within 14 days of drafting, the
  scan's sheets as the attachment, the executor), editable part by part beside its PDF, with the provider in one select
  field with search (a request has one addressee), over the most written-to first, by name or ЄДРПОУ, with DocNet's
  directory searched from the same list. The letter lives in the page until it is saved as a draft or created in DocNet;
  leaving the page drops it, and nothing is stored. Once created, the page returns to the appeal's «Запити» tab
  (`?tab=requests`). Its text is the template of the department's requests (two sent requests read, 2026-12-26): the
  same in every request but for those fields, so the model picks the provider and opens the letter rather than writing
  it. The page shows the form, the PDF or both side by side, with the appeal page's kind of toggle, remembered across
  visits; never one under the other. Its actions (save the draft, download the PDF, create in DocNet) sit right of the
  toggle as icons with their names in tooltips, so the PDF alone still has them.
- **A request's letter can be saved in Suplika as a draft without going to DocNet** (2026-12-26): the letter and its
  provider, kept until the request is created in DocNet, which removes the draft, or until deleted. Drafts head the
  «Запити» tab as «Чернетка в Супліці» and reopen on the request page (`?draft=`); DocNet's own NEW requests stay
  DocNet's drafts.
- **«Створити в DocNet» on the request page creates the request as executors do now** (2026-12-26): an unsigned outgoing
  document (state NEW) of kind `02out_zvg`, the year's journal as the latest request's, linked to the appeal
  (`toDocumentID`), made by the appeal's executor's post and department, the note «запит <номер>», the letter as its
  file (uploaded with `setDocument`, rendered on the server from the page's letter), and the provider as addressee, sent
  the way the department last sent that provider a request (СЕВ ОВВ, `govUA`, or post when never). The executor sends it
  for signing in DocNet (`startReconciliation` with a signing stage); signing registers it and DocNet sends it. A
  planned write: it refuses if the appeal's state or its outgoing documents changed since the page opened. It needs a
  provider and the signer's name, and its tooltip says which is missing; the letter is addressed to the chosen provider
  and signed by the appeal's executor («Ім'я ПРІЗВИЩЕ» from DocNet's full name, surname first), and a small button by
  each field puts that back after an edit; the chat creates it the same way unless the user names another signer.
- **Letters are rendered as PDF on Suplika's server,** with pdfkit, in the department's form and Tinos (Times New
  Roman's metrics), because DocNet holds every request's letter as PDF (8,438 of 8,438) and executors today write it in
  Word and upload a PDF. The emblem is missing until we have the image; DocNet adds the registration mark.
- **«Групи питань та питання» under administration:** one table, each group a row with its questions under it, since
  a question belongs to one group; read-only, with one «Оновити з DocNet» button. Named explicitly for now; when other
  lists from DocNet arrive, they get one generic menu item, not a menu item each.

## AI

- **Gemma through OpenRouter for the assistant and OCR** (2026-12-31; replaces Gemini by default):
  `google/gemma-4-31b-it` when `OPENROUTER_API_KEY` is set, through its OpenAI-compatible API, since an open-weights
  model could later run inside the regulator's infrastructure and OpenRouter has none of the 16,000 input tokens a
  minute Google's Tier 1 allows Gemma, which a conversation with tool calls exceeds. Without it, Gemini through
  Google's API (`gemini-3.5-flash`) as before. `SUPLIKA_ASSISTANT_MODEL` and `SUPLIKA_OCR_MODEL` pick other models at
  the same provider.
- **Any OpenAI-compatible server for the models** (2026-12-31): `SUPLIKA_MODEL_URL` (with `SUPLIKA_MODEL_API_KEY`
  and both model variables) comes before OpenRouter and Gemini, so a self-hosted vLLM, the way the regulator would run
  a model, works without code changes. Tried on Hugging Face endpoints with vLLM: Gemma 4 12B (`google/gemma-4-12B-it`,
  with `--tool-call-parser gemma4` and `--reasoning-parser gemma4`) handled tool calls, Ukrainian answers and a printed
  scan; Gemma 3 and models built on it (MamayLM 12B) chose tools right but answered with imitated tool output or `[]`,
  as Gemma 3 has no tool-call format of its own. So the smallest model to size the regulator's hardware for is Gemma 4
  12B.
- **PDF scans go to every model but Gemini as page images** (2026-12-31), rendered with pdf.js at 2,000 px on the
  longer side: vLLM refuses PDFs, and OpenRouter would have Mistral OCR turn them into text ($2 per 1,000 pages), so the
  chosen model would not read them.
- **Assistant:** through the AI SDK, with read-only tools over Suplika's database and the open page, a tool to
  recognize a document on request, and `create_resolution_in_docnet`, which needs the person's approval in the chat
  (the AI SDK's `needsApproval`), `get_question_classifier`, and `set_appeal_classification_in_docnet`, also on
  approval, so the assistant can check an appeal's classification against its text and correct it; DocNet citizen
  search, a citizen's appeals in DocNet with who executed them, and `set_appeal_citizen_in_docnet` on approval, so it
  can find the citizen named in the text, point out earlier appeals and propose the last one's executor;
  `find_providers` and `open_provider_request`, which opens the request page with the provider it found, and
  `create_provider_request_in_docnet` on approval, with the standard letter and the signer it asked for;
  conversations persist. The tools are to move into the MCP server.
- **OCR behind an `Ocr` interface:** any AI SDK model that reads files, or a model inside the regulator's
  infrastructure later.
- **Gemma is good enough for OCR, handwriting included** (2026-12-27), since the department gets few handwritten
  letters. Tried on four public handwritten statements (620 px photos) through OpenRouter: Gemma 4 31B read neat
  handwriting almost word for word; on cursive it misread names and stamp numbers with plausible text instead of
  marking them unreadable, so recognized names and numbers need a person's check.
- **The chat keeps tool calls out of the way** (2026-12-26), as Claude does: calls in a row fold into one muted line
  that names the current step in plain words while it runs, then counts the steps. Opened, it lists them; each opens
  on the tool's name, arguments and result, for debugging. Cards asking for a decision stay in full view.
- **An empty chat offers requests for the page open** (2026-12-26): what the assistant can do there and a few
  requests its tools answer. On an appeal's page they follow the department's order from the appeal's state: a new
  one gets its citizen, classification and registration; one under consideration, its resolution; one in execution,
  its request to the provider.

## Planned

- **Signing with КЕП in Suplika, deferred (2026-12-26).** DocNet's signatures are qualified e-signatures made in the
  browser with ІІТ's library and stored in `iit_signature` (signer, signature, certificate, timestamp): 1,427 of the
  latest 5,000 since 2025 are resolutions. Signing a resolution is that signature, sent with
  `iit_signature.saveSignature`, then the workflow event `sign` («Проєкт» to «Підписано»). Direction: Suplika's page
  signs with ІІТ's browser library (EUSign) and the head's own key (file, token or cloud), so the key never reaches
  Suplika's server; the server sends the signature and the event as a planned write. Open: exactly which bytes and
  which CAdES form DocNet signs for a resolution (in DocNet's ІІТ client module), what `saveSignature` takes, whether
  DocNet accepts a signature sent by the integration account (likely not: the same identity problem as writes in the
  person's name, which CERT2 login with the same key could solve), and a test key from ІІТ's test CA trusted by the
  test server.
- **Access model, deferred (2026-12-27).** Fixed: nobody can do more through Suplika than DocNet allows them, and
  every change in DocNet is traceable to the person who made it. Open: own roles in Suplika over the integration
  account (simple, but a second set of permissions to keep in line with DocNet, and DocNet shows the integration
  account as the author), or acting in DocNet as the signed-in person, so DocNet checks rights and records the real
  author (needs a way in: `UBIP <their login>` from the whitelisted server, untested; or their own key), with a
  read-only account for background work and search results filtered by DocNet. Tactical, so out of the stakeholder
  spec.
- **The MCP server to DocNet:** the assistant's tools exposed over MCP, so any MCP client can use them, the chat in
  Suplika included.
- **Batch resolutions from the chat:** several appeals in one confirmation.
- **Changing or deleting an unsigned draft in DocNet** through the chat, also on confirmation.
- **Sending a created request for signing from Suplika:** the signing stage with the head (`doc_recstage` of kind
  SIGN, `doc_recparticipant`) and `startReconciliation`.
- **Requests beyond the template:** questions specific to the complaint written by the model, and requests to the
  technical body for measurements, once the department describes its rules for them.
- **Measure the assistant's classification** against the department's labels: all 16,201 appeals on the test server
  are classified.
- **A periodic check for changes in DocNet, deferred (2026-12-26).** Refreshing on open keeps only what someone looks
  at current; filters, counts, workload and the assistant's searches use the copy of appeals nobody opened. Direction:
	- **A server job every few minutes,** not the browser, so it runs once for everyone and whether or not a page is
	  open; its interval a setting, as production's DocNet may be slower than the test server.
	- **What changed since where the last check reached,** by DocNet's clock, kept in `sync_marks` like the fetch of
	  new appeals, with the same overlap: appeals by their modification time, and resolutions by theirs, as a
	  resolution change does not change its appeal's.
	- **Only appeals Suplika already holds** are refreshed; new ones stay the fetch of new appeals, or the job does
	  both in one pass.
	- **Pages learn of a change** by reloading what they show when the job reports it (or on their next refresh);
	  how, polling or a server push, is open.
	- **Open:** whether DocNet lists resolutions by modification time cheaply enough, and appeals that leave the
	  department's view (moved, or access withdrawn), which no modification query shows.
- **A deadlines view** once tracking terms matters.
- **Login and roles, deferred (2026-12-25):** no login yet. Direction: log in with the person's digital certificate
  (no passwords through Suplika); DocNet stays the source of truth for people and roles, which Suplika copies and maps
  to a few roles of its own; writes to DocNet carry the person's identity, through a DocNet session in their name if
  DocNet enables certificate login (CERT2), else by the person signing. Needs DocNet's administrators: read access to
  `uba_userrole`, `uba_usergroup` and `uba_userCertificate` (403 now) and CERT2 enabled. DocNet offers no OpenID
  Connect.
