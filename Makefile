# AgentManager — build & deployment helpers
#
# Quick start:
#   make build
#   make run AUTH_PASSWORD=changeme-for-real
#   make logs

IMAGE     ?= agent-manager
TAG       ?= latest
CONTAINER ?= agent-manager
PORT      ?= 3001
DATA_VOL  ?= agent-manager-data
# Host directory exposed to shells inside the container (mounted at /workspace).
WORKSPACE ?= $(HOME)/git

.DEFAULT_GOAL := help
.PHONY: help build run stop restart logs shell status clean dev install local-build local-start

help: ## Show this help
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

## ---- Docker ---------------------------------------------------------------

build: ## Build the production image
	docker build -t $(IMAGE):$(TAG) .

run: ## Run the container (requires AUTH_PASSWORD=...; optional SESSION_SECRET, GH_TOKEN, WORKSPACE, PORT)
	@test -n "$(AUTH_PASSWORD)" || { echo "error: AUTH_PASSWORD is required, e.g. 'make run AUTH_PASSWORD=...'"; exit 1; }
	docker run -d --name $(CONTAINER) \
		--restart unless-stopped \
		-p $(PORT):3001 \
		-v $(DATA_VOL):/data \
		-v $(WORKSPACE):/workspace \
		-e AUTH_PASSWORD='$(AUTH_PASSWORD)' \
		$(if $(SESSION_SECRET),-e SESSION_SECRET='$(SESSION_SECRET)',) \
		$(if $(GH_TOKEN),-e GH_TOKEN='$(GH_TOKEN)',) \
		$(IMAGE):$(TAG)
	@echo "AgentManager: http://localhost:$(PORT)  (projects live under /workspace)"

stop: ## Stop and remove the container (tmux shells inside die with it)
	-docker rm -f $(CONTAINER)

restart: stop run ## Recreate the container

logs: ## Tail container logs
	docker logs -f $(CONTAINER)

shell: ## Open a bash shell inside the running container
	docker exec -it $(CONTAINER) bash

status: ## Container + healthcheck status
	docker ps --filter name=$(CONTAINER) --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'

clean: stop ## Remove container and image (keeps the /data volume)
	-docker rmi $(IMAGE):$(TAG)

## ---- Local (no Docker) -----------------------------------------------------

install: ## npm install for both workspaces
	npm install

dev: ## Run dev servers (Vite + API with --watch)
	npm run dev

local-build: ## Build the SPA into web/dist
	npm run build

local-start: local-build ## Serve SPA + API as one local process
	npm start
