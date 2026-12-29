# CLAUDE.md

Read and follow [AGENTS.md](./AGENTS.md) as the authoritative engineering guide for this repository.

## OpenSpec Workflow

- Authoritative capability specs live in `openspec/specs/<capability>/spec.md`, and the Business Rule – User Story – Acceptance Criteria mapping lives in `openspec/traceability-matrix.md`.
- Project-level OpenSpec rules and constraints are configured in `openspec/config.yaml`, with project-scoped skills installed under `.claude/skills/` and `.agents/skills/`.
- Before implementing any behavioral change, read the relevant capability spec and follow the OpenSpec lifecycle (`openspec-propose` → review → `openspec-apply-change` → `openspec-archive-change`), updating `openspec/traceability-matrix.md` and verifying with `openspec validate --all --strict`.
