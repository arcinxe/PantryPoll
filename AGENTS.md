# PantryPoll project instructions

Before planning or changing code, read `PANTRYPOLL_SPEC.md` in full. It is the product and architecture source of truth for this repository.

## Working rules

- Preserve the requirements and acceptance criteria in `PANTRYPOLL_SPEC.md`. Do not silently reinterpret them.
- Before implementation, inspect the repository, summarize the current state, and propose a milestone plan aligned with Section 18 of the specification.
- Keep business rules and authorization in the NestJS backend. Never rely on frontend-only checks for permissions, selection limits, vote limits, invitation expiry, or revocation.
- Use PostgreSQL constraints and transactions for data invariants. Test concurrent selection capacity and vote-limit enforcement against PostgreSQL.
- Preserve the key product rules: nullable quantity means unlimited/untracked; positive quantity caps selections per item per invitation; quantity zero means unavailable; capacity is not global across invitations; guest selections never decrement stored quantity; vote caps are shared across upvotes and downvotes per template and invitation; guest-visible response summaries never reveal other guests' identities.
- Preserve anonymous browser identity across invitations and allow nickname changes without replacing the hidden identity.
- Polish is required for required guest-facing content; English translations are optional. The administration interface is English-only.
- Prefer simple solutions and the smallest practical dependency set. Do not add services such as Redis, a message broker, Kubernetes, or object storage without explicit approval.
- Use current official documentation for Svelte 5/SvelteKit 3, NestJS, Drizzle, and PostgreSQL. Do not mix obsolete framework examples into new code.
- Implement in small, runnable milestones. Add migrations, validation, and automated tests with each feature.
- Do not implement items listed as MVP non-goals in `PANTRYPOLL_SPEC.md` unless explicitly requested.
