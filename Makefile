SHELL := /bin/bash

.PHONY: help up down ps init migrate gen studio dev clean

help:
	@echo "Available targets:"
	@echo "  make up        - start postgres + pgadmin"
	@echo "  make down      - stop and remove containers"
	@echo "  make ps        - list containers"
	@echo "  make init      - init db + prisma migrate + generate"
	@echo "  make migrate   - create/prisma migrate dev"
	@echo "  make gen       - prisma generate"
	@echo "  make studio    - open prisma studio"
	@echo "  make dev       - run next dev (with .env set)"
	@echo "  make clean     - remove containers + volumes (data will be lost)"

up:
	docker-compose up -d

down:
	docker-compose down

ps:
	docker-compose ps

init: up
	@echo "Waiting for postgres to be ready..."
	until docker exec radinho-postgres pg_isready -U radinho; do sleep 1; done
	@echo "Postgres is ready, running prisma migrate dev..."
	DATABASE_URL=\"postgresql://radinho:radinho@localhost:5432/radinho?schema=public\" npx prisma migrate dev --name init --preview-feature
	DATABASE_URL=\"postgresql://radinho:radinho@localhost:5432/radinho?schema=public\" npx prisma generate

migrate:
	DATABASE_URL="postgresql://radinho:radinho@localhost:5432/radinho?schema=public" npx prisma migrate dev

gen:
	DATABASE_URL="postgresql://radinho:radinho@localhost:5432/radinho?schema=public" npx prisma generate

studio:
	DATABASE_URL="postgresql://radinho:radinho@localhost:5432/radinho?schema=public" npx prisma studio

dev:
	DATABASE_URL=\"postgresql://radinho:radinho@localhost:5432/radinho?schema=public\" yarn dev

clean:
	docker-compose down -v
