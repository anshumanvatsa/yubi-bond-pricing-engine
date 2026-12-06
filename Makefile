.PHONY: run run-local test bench evaluate
IMAGE ?= bond-desk

# One command, end to end, inside a pinned container: tests, sample evaluation, benchmark, UI on :8080
run:
	docker build -t $(IMAGE) .
	docker run --rm -p 8080:8080 $(IMAGE)

# Same pipeline without Docker (needs Node >= 20)
run-local:
	npm run demo

test:
	npm test

bench:
	npm run bench

evaluate:
	node scripts/evaluate.js $(FILE)
