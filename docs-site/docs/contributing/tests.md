---
id: tests
title: Tests
sidebar_position: 2
---

# Tests

Every pull request runs both suites. Each one also reads the other side's source files, so run both before you push. The pull request check also runs ESLint (`npm run lint:eslint`). An image is tagged only from a commit that passes the backend tests, the frontend tests and ESLint: the image workflows run them again on every push to `beta` or `test-publish`, every release tag and every night.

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
