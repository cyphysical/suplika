.PHONY: lint test-integration test-integration-debug db-start db-stop migrate-up migrate-down migrate-create sync

# Where integration tests keep downloaded documents. *.local is git-ignored; the scans hold personal data.
DOWNLOAD_DIR := $(CURDIR)/downloads.local

# A development PostgreSQL in a git-ignored folder of the project, so it holds the synced scans next to the code and
# needs no system service. Put SUPLIKA_DATABASE_URL=postgres://localhost:$(DB_PORT)/suplika in .env.local.
PG_BIN := /opt/homebrew/opt/postgresql@18/bin
DB_DIR := $(CURDIR)/pgdata.local
DB_PORT := 5433

lint:
	golangci-lint run ./...

# Creates the cluster and the suplika database on first use, then starts the server in the background.
db-start:
	test -d $(DB_DIR) || $(PG_BIN)/initdb -D $(DB_DIR) --auth=trust --username=$(USER) --encoding=UTF8 >/dev/null
	$(PG_BIN)/pg_ctl -D $(DB_DIR) -o "-p $(DB_PORT) -k $(DB_DIR) -c listen_addresses=localhost" -l $(DB_DIR)/server.log \
		-w start
	$(PG_BIN)/psql -h localhost -p $(DB_PORT) -d postgres -tAc "select 1 from pg_database where datname = 'suplika'" \
		| grep -q 1 || $(PG_BIN)/createdb -h localhost -p $(DB_PORT) suplika

db-stop:
	$(PG_BIN)/pg_ctl -D $(DB_DIR) -w stop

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
