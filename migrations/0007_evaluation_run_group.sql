-- Migration: 0007_evaluation_run_group.sql
-- Concern: Persisted evaluation group identifier on evaluation_run so every metric run
--          written by one capability evaluation shares a group (NFR-025, NFR-026, NFR-027).
-- Spec: docs/ChangeProof/schema.md (EvaluationRun.evaluationGroupId), docs/ChangeProof/nfr.md
--       (Evaluation records).
-- Rollback: forward-only; a compensating migration that drops the column, never an edit of
--           this file after merge.
--
-- Expand step only: the column is added NOT NULL with an empty default so rows written
-- before evaluation groups existed remain valid; those legacy rows are backfilled to their
-- own run id, which makes each an isolated group. New writes always supply a real group id.
-- No index is earned: grouping reads are served by the existing
-- idx_evaluation_run_cloud_cap_run_at path and the primary key.

ALTER TABLE evaluation_run
  ADD COLUMN evaluation_group_id VARCHAR(128) NOT NULL DEFAULT '';

UPDATE evaluation_run
  SET evaluation_group_id = id
  WHERE evaluation_group_id = '';
