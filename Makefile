.DEFAULT_GOAL := help

PYTHON ?= $(if $(wildcard server/.venv/bin/python),$(CURDIR)/server/.venv/bin/python,python3)
UVICORN ?= $(if $(wildcard server/.venv/bin/uvicorn),$(CURDIR)/server/.venv/bin/uvicorn,uvicorn)
API_HOST ?= 127.0.0.1
API_PORT ?= 8011
API_BASE_URL ?= http://$(API_HOST):$(API_PORT)
MCP_MODE ?= stdio
MCP_TOKEN ?=
RUNS ?= 50

.PHONY: help verify test-backend lint-admin dev-api dev-admin \
	docker-up docker-down docker-pg docker-demo \
	eval-rag eval-agent compare-langgraph bench demo-mcp

help: ## Show available targets
	@printf "\nRenoFlow Developer Commands\n"
	@printf "===========================\n"
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\nOverrides: API_BASE_URL=$(API_BASE_URL) MCP_MODE=$(MCP_MODE) RUNS=$(RUNS)\n\n"

verify: ## Run all local checks (backend, admin, mini-program, assets & scripts)
	./scripts/verify-local.sh

test-backend: ## Run backend pytest suite
	cd server && $(PYTHON) -m pytest -q

lint-admin: ## Run Biome lint and TypeScript check in admin/
	cd admin && npm run lint

dev-api: ## Start FastAPI reload server on 127.0.0.1:8011
	cd server && $(UVICORN) app.main:app --reload --host $(API_HOST) --port $(API_PORT)

dev-admin: ## Start Umi Max admin dev server on port 5174
	cd admin && npm run dev

docker-up: ## Build and start default SQLite Docker Compose stack
	docker compose up --build -d --wait

docker-down: ## Stop and remove Docker Compose containers (keeps volumes)
	docker compose down

docker-pg: ## Build and start PostgreSQL 16 + pgvector Compose stack
	docker compose -f docker-compose.yml -f deploy/docker-compose.pg.yml up --build -d --wait

docker-demo: ## Build and start public DEMO_MODE stack (uses deploy/.env.demo)
	docker compose --env-file deploy/.env.demo -f docker-compose.yml -f deploy/docker-compose.demo.yml up --build -d --wait

eval-rag: ## Run RAG hybrid retrieval benchmark (BM25 / Vector / RRF / Rerank)
	$(PYTHON) scripts/eval_rag.py

eval-agent: ## Run Agent structured extraction evaluation against running API
	$(PYTHON) scripts/eval_agent.py --base-url $(API_BASE_URL)

compare-langgraph: ## Benchmark Native DB State Machine vs LangGraph HITL ($(RUNS) runs)
	$(PYTHON) scripts/compare_langgraph_vs_native.py --runs $(RUNS)

bench: ## Run async HTTP concurrency benchmark (c=10/30/50)
	cd server && PYTHONPATH=. $(PYTHON) ../scripts/bench_concurrency.py

demo-mcp: ## Run end-to-end MCP demo CLI (MCP_MODE=stdio|http, optional MCP_TOKEN)
	$(PYTHON) scripts/demo_mcp.py --mode $(MCP_MODE)$(if $(filter http,$(MCP_MODE)), --base-url $(API_BASE_URL),)$(if $(MCP_TOKEN), --token $(MCP_TOKEN),)
