# Instructions for agents

## Documentation

- **Keep the docs normalized.** Each fact lives in exactly one document. Other documents link to it instead of repeating
  or summarising it, so the copies can't drift apart. Before adding something, check whether another document already
  covers it; if so, link there or move the fact to the one place it belongs.
- **Where things live:**
	- `README.md`: the vision, where AI could help and the department's priorities, the solution concept, what we know
	  about DocNet, constraints, known unknowns about the solution, next steps.
	- `docs/process.md`: how the department handles appeals today, as described by the department, and open questions
	  about that process. It describes the process as it is, not plans or priorities.
- **Only informative text.** Keep a sentence only if it states a fact, a decision, a constraint or an open question that
  could inform a decision. No slogans, buzzwords, filler labels or meta sentences about the document itself.
- **Sources.** Mark each fact or idea that comes from the department with its source: «ТЗ» (the department's
  requirements document, sent before the meetings) or a meeting date. The ТЗ, meeting transcripts and recordings are
  sources kept outside git; they name people.
- **Language.** Documents the department reads or confirms (the README and everything under `docs/`) are in Ukrainian,
  using the department's own terms (виконавець, резолюція, «Короткий зміст»). Code, comments, commit messages, specs and
  these instructions are in English. Keep one language version of each document, never a translation alongside it.
- **Formatting.** Hard-wrap Markdown at 120 columns, counting a tab as 4, the way GoLand's Reformat does: fill lines
  evenly and rewrap the whole paragraph after an edit. Indent nested lists with a tab. Leave code blocks, Mermaid and
  tables unwrapped.
- **Names.** Write Megapolis.DocNet or DocNet, never Doc.Net.

## Code

- **Explicit over implicit.** Library packages take everything they need as parameters: configuration, HTTP clients,
  limits. They don't read environment variables or files, and have no hidden defaults or side effects. Reading
  configuration is the job of the program or test that uses the library.
- **Lint.** After changing Go code, run `make lint` ([golangci-lint](https://golangci-lint.run/docs/), configured in
  `.golangci.yml`) and fix every issue it reports before calling the work done. Formatting and whitespace issues can be
  fixed with `golangci-lint run --fix ./...`. Don't silence an issue with `//nolint` or a config exclusion without
  saying why.

## Confidentiality and local configuration

- **The client may be named.** The organization's name is fine in docs and code.
- **Server addresses, account names and credentials are never committed or hard-coded.** They come only from uncommitted
  local files (`*.local`, such as `.env.local`, which `.gitignore` already excludes). Code reads them from the
  environment or those files, and docs refer to them by variable name, not value.
- **People by role.** Don't commit people's names or citizens' personal data; refer to staff by role. Meeting
  transcripts and exported conversations stay out of git.
