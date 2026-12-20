.PHONY: lint test-integration test-integration-debug

# Where integration tests keep downloaded documents. *.local is git-ignored; the scans hold personal data.
DOWNLOAD_DIR := $(CURDIR)/downloads.local

lint:
	golangci-lint run ./...

# Runs the tests that call real servers, with settings from .env.local. -count=1 disables the test cache, since the
# servers' data changes between runs.
test-integration:
	set -a && . ./.env.local && set +a && DOCNET_DOWNLOAD_DIR=$(DOWNLOAD_DIR) \
		go test -v -tags integrations -count=1 ./...

# Same, logging every HTTP request and response. Responses can hold personal data: keep the output local.
test-integration-debug:
	set -a && . ./.env.local && set +a && DOCNET_DOWNLOAD_DIR=$(DOWNLOAD_DIR) DOCNET_DEBUG_HTTP=1 \
		go test -v -tags integrations -count=1 ./...
