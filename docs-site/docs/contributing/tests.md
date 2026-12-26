---
id: tests
title: Tests
sidebar_position: 2
---

# Tests

A pull request runs the backend suite when it changes `backend/`, and the frontend suite when it changes `frontend/`. Run the side you changed before you push.

## Backend

Backend tests live in `backend/tests/` and run with pytest (installed by `requirements.txt`):

```bash
cd backend
source venv/bin/activate
pytest tests -m "not db" -n auto --dist worksteal   # every test that needs no database, on every core
pytest tests -m db                                  # the database tests, one at a time
```

`-n auto` uses every core; each worker needs about 600 MB of memory, so give `-n` a number on a small machine. One file or one test runs without it: `pytest tests/test_app.py`.

Tests that need Postgres are marked `db` (`tests/database_tests.py` has the rules) and skip unless `DATABASE_URL` is set. They share one database, so never run them with `-n`.

## Frontend

`npm test` runs every file that matches `src/**/*.test.ts`, `eslint-rules/*.test.mjs` or `scripts/*.test.js` with the Node test runner (Node 24):

```bash
cd frontend
npm test                                                    # every test file
node --experimental-test-module-mocks --import tsx --test src/i18n/messages-parity.test.ts   # one file
npm run lint                                                # ESLint, then every test file
```

A new test file with one of those names is picked up; it needs no script. A test file with another name (`.test.tsx`, `.spec.ts`) fails `src/lib/test-script.test.ts`. There is no browser test runner: screen rules are checked by reading the component source.

There are no end-to-end tests. Because of this, pull requests are expected to carry manual testing notes — what you tested, on which VyOS versions — as described in `CONTRIBUTING.md`.
