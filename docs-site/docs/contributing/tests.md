---
id: tests
title: Tests
sidebar_position: 2
---

# Tests

Both suites run on every pull request. Run them before you push.

## Backend

Backend tests live in `backend/tests/` and run with pytest (installed by `requirements.txt`):

```bash
cd backend
source venv/bin/activate
pytest tests -n auto --dist worksteal
```

`-n auto` uses every core; each worker needs about 600 MB of memory, so give `-n` a number on a small machine. One file or one test runs without it: `pytest tests/test_app.py`.

Tests that need Postgres skip unless `DATABASE_URL` is set. They share one database, so run them one at a time: `pytest tests -m db`. A test module that reads `DATABASE_URL` is marked `db` by `tests/conftest.py`.

## Frontend

Frontend tests are the `*.test.ts` files next to the code under `frontend/src/`. They run with the Node test runner (Node 24):

```bash
cd frontend
npm test                                      # every test file
npx tsx --test src/i18n/messages-parity.test.ts   # one file
npm run lint                                  # ESLint, then every test file
```

A new test file is picked up by its name; it needs no script. There is no browser test runner: screen rules are checked by reading the component source.

There are no end-to-end tests. Because of this, pull requests are expected to carry manual testing notes — what you tested, on which VyOS versions — as described in `CONTRIBUTING.md`.
