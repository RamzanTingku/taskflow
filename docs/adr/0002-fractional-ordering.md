# ADR 0002: Fractional positions for card ordering

**Status:** accepted · 2026-12-10

## Context
Drag-and-drop reorders cards constantly. Integer indexes force rewriting every row below the moved card, and those writes conflict when two people drag at once.

## Decision
Each task stores a float `position`. A moved card takes the midpoint of its new neighbours, so a move is a single-row update. When the gap between neighbours drops below 1e-6, the column is renumbered in one transaction.

## Consequences
- Moves are O(1) writes and are broadcast as one `task:moved` event.
- Clients sort by `position`, so they apply remote moves without refetching the board.
