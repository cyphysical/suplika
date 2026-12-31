.PHONY: lint test-integration test-integration-debug db-start db-stop migrate-up migrate-down migrate-create sync serve dev

# Where integration tests keep downloaded documents. *.local is git-ignored; the scans hold personal data.
DOWNLOAD_DIR := $(CURDIR)/downloads.local

# The development PostgreSQL, run by Docker Compose (compose.yaml) on 127.0.0.1:5433, with its user and password from
# .env.local. Its data lives in the Compose volume suplika_pgdata; db-stop keeps it.
COMPOSE := docker compose --env-file .env.local

lint:
	golangci-lint run ./...

db-start:
	$(COMPOSE) up -d --wait

db-stop:
	$(COMPOSE) down

# golang-migrate's CLI, built with its pgx v5 driver at the version go.mod uses for the library, so nothing needs
# installing. The driver wants the URL scheme pgx5://, so SUPLIKA_DATABASE_URL's postgres:// is swapped for it.
MIGRATE := go run -tags pgx5 github.com/golang-migrate/migrate/v4/cmd/migrate
MIGRATIONS := pkg/store/migrations
MIGRATE_DB = set -a && . ./.env.local && set +a && \
	$(MIGRATE) -path $(MIGRATIONS) -database "$$(echo "$$SUPLIKA_DATABASE_URL" | sed -E 's|^postgres(ql)?://|pgx5://|')"

# Applies the migrations the database does not have yet. The sync command and the tests apply them too.
migrate-up:
	$(MIGRATE_DB) up

# Reverts the last migration.
migrate-down:
	$(MIGRATE_DB) down 1

# Adds an empty up and down migration: make migrate-create NAME=add_incoming_documents
migrate-create:
	test -n "$(NAME)" || (echo 'usage: make migrate-create NAME=<snake_case_name>' && exit 1)
	$(MIGRATE) create -ext sql -dir $(MIGRATIONS) -seq -digits 6 $(NAME)

# Runs the tests that call real servers, with settings from .env.local. The sync tests also need the database from
# db-start. -count=1 disables the test cache, since the servers' data changes between runs.
test-integration:
	set -a && . ./.env.local && set +a && DOCNET_DOWNLOAD_DIR=$(DOWNLOAD_DIR) \
		go test -v -tags integrations -count=1 ./...
	set -a && . ./.env.local && set +a && npm test

# Same, logging every HTTP request and response. Responses can hold personal data: keep the output local.
test-integration-debug:
	set -a && . ./.env.local && set +a && DOCNET_DOWNLOAD_DIR=$(DOWNLOAD_DIR) DOCNET_DEBUG_HTTP=1 \
		go test -v -tags integrations -count=1 ./...

# Runs one sync from DocNet into the database from db-start, with settings from .env.local. Override the limits with
# make sync APPEALS=0 FILES=0 for no limit.
APPEALS := 50
FILES := 50
sync:
	set -a && . ./.env.local && set +a && \
		go run ./cmd/suplika-sync -appeals $(APPEALS) -files $(FILES) -overlap 5m -page-size 100

# The models' API key comes from .env.local: OPENROUTER_API_KEY for OpenRouter (default google/gemma-4-31b-it), else
# GEMINI_API_KEY for Google's API (default gemini-3.5-flash), each as the key or as a 1Password reference
# (op://vault/item/field), which this reads with the op CLI so the key itself is in no file. Neither set, the assistant
# only shows previews and there is no OCR. SUPLIKA_ASSISTANT_MODEL and SUPLIKA_OCR_MODEL pick other models at the same
# provider for the assistant and for reading scans. SUPLIKA_MODEL_URL, an OpenAI-compatible server's API (such as
# vLLM's, ending in /v1), comes before both, with SUPLIKA_MODEL_API_KEY and both model variables set.
# SUPLIKA_DOCNET_WRITES=allow lets the assistant offer changes in DocNet, each sent only once the person confirms it
# in the chat; unset, it only reads.
RESOLVE_SECRETS := case "$$GEMINI_API_KEY" in op://*) GEMINI_API_KEY="$$(op read "$$GEMINI_API_KEY")" || exit 1;; esac && \
	case "$$OPENROUTER_API_KEY" in op://*) OPENROUTER_API_KEY="$$(op read "$$OPENROUTER_API_KEY")" || exit 1;; esac && \
	case "$$SUPLIKA_MODEL_API_KEY" in op://*) SUPLIKA_MODEL_API_KEY="$$(op read "$$SUPLIKA_MODEL_API_KEY")" || exit 1;; esac

# The server's settings beyond .env.local's DOCNET_* and SUPLIKA_DATABASE_URL: SUPLIKA_PAGE_SIZE is the number of
# appeals per DocNet request. Loopback only: the server has no authentication and serves citizens' scans.
SERVER_ENV := SUPLIKA_ADDR=127.0.0.1:8080 SUPLIKA_PAGE_SIZE=100

# Builds the front end and the server, and serves both at http://127.0.0.1:8080/, with settings from .env.local and
# the database from db-start.
serve:
	npm run build
	set -a && . ./.env.local && set +a && $(RESOLVE_SECRETS) && $(SERVER_ENV) npm start

# Runs the server with reloading on 127.0.0.1:8080 and Vite's dev server, which proxies /api to it, at
# http://localhost:5173/. Ctrl-C stops both.
dev:
	set -a && . ./.env.local && set +a && $(RESOLVE_SECRETS) && export $(SERVER_ENV) && \
		(npm run dev-server & server=$$!; trap 'kill $$server' EXIT; npm run dev)
