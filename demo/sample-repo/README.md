# Demo Notes API

A small REST API for personal notes, bundled with Codebase Onboarder as its demo repository.

## Getting started

```sh
npm install
cp .env.example .env
npm run dev
```

The server listens on port 3000. Requests need an `x-api-token` header matching `API_TOKEN`.

## Endpoints

- `GET /health` - liveness check
- `GET /notes` - list notes, newest first
- `POST /notes` - create a note
- `DELETE /notes/:id` - delete a note

## Project layout

- `src/routes` - HTTP routes
- `src/services` - business logic
- `src/db` - storage (in memory)
- `src/middleware` - authentication
