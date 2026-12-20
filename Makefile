.PHONY: lint test-integration

lint:
	golangci-lint run ./...

# Runs the tests that call real servers, with settings from .env.local. -count=1 disables the test cache, since the
# servers' data changes between runs.
test-integration:
	set -a && . ./.env.local && set +a && go test -tags integrations -count=1 ./...
