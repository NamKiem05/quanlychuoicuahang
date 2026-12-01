# Legal module: migrations and database tests

Apply the migrations in the Supabase SQL Editor in this order, then run each test file. Every test
runs in one transaction and ends with `rollback`, so it leaves no data behind. The SQL Editor shows
only the last result: a passing file shows a single row `<name>: all checks passed`; a failing check
stops with an error whose text starts with the step number (for example `8: …`).

| Order | Migration | Then run |
| --- | --- | --- |
| 1 | `202612010003_reserved_store_slugs.sql` | `reserved_store_slugs.sql` |
| 2 | `202612010004_legal_documents.sql` | `legal_documents.sql` |
| 3 | `202612010005_legal_notifications_reports_drafts.sql` | `legal_admin_tools.sql` |
| 4 | `202612010006_legal_actor_names.sql` | `legal_actor_names.sql` |
| 5 | `202612010007_legal_public_versions.sql` | `legal_public_versions.sql` |
| 6 | `202612010008_legal_signup_acceptance.sql` | `legal_signup_acceptance.sql` |

## Preconditions

Published versions can never be changed or deleted, not even inside a test transaction. The tests
therefore publish documents that must not have been published yet on the project they run on:

| Test | Needs never published |
| --- | --- |
| `legal_documents.sql` | Điều khoản dịch vụ (an existing draft is set aside inside the test and restored by the rollback) |
| `legal_admin_tools.sql` | Chính sách thanh toán; also expects the seeded drafts to still contain `[Cần bổ sung` |
| `legal_public_versions.sql` | Chính sách cookie |
| `legal_signup_acceptance.sql` | Chính sách bảo mật |

Run them on GrowDesk Test right after applying the migrations, before anyone publishes real
documents there. Once real documents are published, run them on a fresh test database (or a
Supabase branch) instead; they are not meant for production.

## Application tests

`npm run test:unit` covers the content validator (`tests/legal-content.test.mjs`) and the renderer and
version comparison (`tests/legal-render-compare.test.mjs`), among the other unit tests of the project.
