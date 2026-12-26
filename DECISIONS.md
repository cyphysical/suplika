# Decisions

Every product and design decision, one line each, with why: enough to rebuild Suplika from scratch. Details live in
[the design](openspec/changes/rewrite-in-typescript-with-remult/design.md); the department's process and constraints in
[README.md](README.md) and [docs/process.md](docs/process.md). Ideas not yet built are under «Planned».

## Product

- **Suplika works beside Megapolis.DocNet, which stays the system of record.** It reads from DocNet freely and writes
  to it only after a person confirms a preview of exactly what will be sent.
- **Signing stays in DocNet.** Suplika prepares (drafts, assignments); the head signs in DocNet, likely with a qualified
  e-signature.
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

## Data

- **Suplika's IDs are UUIDv7; DocNet's IDs stay on the server,** never in the API.
- **Import on demand, not a background sync:** list a period's appeals from DocNet, pick which to import. The listing
  stays in server memory, so an import stores what DocNet returned, not what the browser sends.
- **«Оновити з DocNet» re-reads chosen appeals whatever their modification time,** because resolution changes do not
  change the appeal's (60 of 100 appeals, 2026-12-24).
- **Scans are fetched when first viewed** and stored once per MD5, shared by appeals.
- **Citizens come with their appeals or from a name search.** A citizen assigned in Suplika is kept across imports
  until sent to DocNet.
- **An executor assigned in Suplika is kept beside DocNet's,** not over it, as pending until sent to DocNet: imports
  keep both and drop the assignment once DocNet names the same person. Lists, filters and workload use the Suplika
  assignment if there is one, else DocNet's executor; a dashed ring marks it as not yet in DocNet.
- **Assigning picks from all executors** with each one's workload (appeals not closed) and, first, who executed the
  citizen's earlier appeals; on the appeal page or for selected rows of the list.
- **Assigning an executor writes a draft resolution in Suplika,** one per appeal, shaped like DocNet's draft (state
  NEW): text, term, executors with roles (main, co-executor, controller, for information), one responsible. Its
  responsible person is the appeal's assigned executor. Written in a form on the appeal page or by the assistant;
  quick assignment creates or updates it. Imports keep it.
- **No resolution templates in Suplika for now:** the department's 15 templates are mostly per executor and only fill
  in fields. Defaults are hard-coded from them: «Прошу опрацювати встановленим порядком», 14 calendar days; the
  assistant can write other terms on request.
- **An executor is a person (`org_employee`), not a position,** so their appeals stay together across positions. The
  appeal's executor is DocNet's fact executor, else the one its resolution makes responsible.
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
- **One DocNet button on a table of appeals:** with nothing selected it imports new appeals; with rows selected it
  refreshes them from DocNet.
- **Appeal page:** the document on the left (scan, text or both side by side), the details card and resolutions on the
  right, with a handle between them to share the width, remembered across visits.
- **Resolutions in tables:** one row per appeal, a summary cell that opens the tree in a side panel beside the list,
  not a modal; the same tree on the appeal page.
- **Sidebar:** administration (executors) grouped at the bottom; collapsed, the logo is «С».

## AI

- **Gemini by default for the assistant and OCR** (`gemini-3.5-flash`), each set separately by
  `SUPLIKA_ASSISTANT_MODEL` and `SUPLIKA_OCR_MODEL`. Gemma (`gemma-4-26b-a4b-it`) works for both, as fast, and could
  run inside the regulator's infrastructure, but Google's Tier 1 allows it 16,000 input tokens a minute (2026-12-26),
  which a conversation with tool calls exceeds. To revisit.
- **Assistant:** through the AI SDK, with read-only tools over Suplika's database and the open page, a tool to
  recognize a document on request, and tools to write or delete an appeal's draft resolution in Suplika (never in
  DocNet); conversations persist.
- **OCR behind an `Ocr` interface:** any AI SDK model that reads files, or a model inside the regulator's
  infrastructure later.

## Planned

- **AI suggests the executor,** a person confirms it in the same picker.
- **Send the draft resolution to DocNet** («Надіслати в DocNet», with a preview); the head signs in DocNet. Needs a
  test write on a test appeal first.
- **Batch actions on the appeals list:** assign an executor, send drafts for the selected appeals.
- **The import listing should also find appeals whose resolutions changed** in the period.
- **A deadlines view** once tracking terms matters.
- **Login and roles, deferred (2026-12-25):** no login yet. Direction: log in with the person's digital certificate
  (no passwords through Suplika); DocNet stays the source of truth for people and roles, which Suplika copies and maps
  to a few roles of its own; writes to DocNet carry the person's identity, through a DocNet session in their name if
  DocNet enables certificate login (CERT2), else by the person signing. Needs DocNet's administrators: read access to
  `uba_userrole`, `uba_usergroup` and `uba_userCertificate` (403 now) and CERT2 enabled. DocNet offers no OpenID
  Connect.
