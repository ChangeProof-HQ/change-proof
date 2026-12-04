// @vitest-environment node
/**
 * Migration invariants for the persisted Incorrect-document flag and supplier backing links.
 * Spec: docs/ChangeProof/schema.md (CertificationRecord.documentStatus/documentIssue/
 *       documentIssueNote/documentFlaggedBy/documentFlaggedAt; SupplierRecord.jiraIssueKey/
 *       confluencePageId), docs/ChangeProof/features/FEAT-010.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = path.join(process.cwd(), 'migrations');
const NOW = '2026-12-04T09:00:00.000Z';

function applyAllMigrations(db: DatabaseSync): void {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
}

describe('0004_registry_document_state.sql (FEAT-009, FEAT-010)', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyAllMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  function seedSupplier(): void {
    db.prepare(
      `INSERT INTO supplier_record (
        cloud_id, id, supplier_code, name, status, risk_tier, owner_id,
        jira_issue_key, confluence_page_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'sup-1',
      'ACM-01',
      'Acme Precision',
      'approved',
      'medium',
      'user-1',
      'ACM-12',
      '998877',
      NOW,
      NOW,
    );
  }

  function seedCertification(overrides: Record<string, unknown> = {}): void {
    const values = {
      documentStatus: 'accepted',
      documentIssue: null,
      documentIssueNote: null,
      documentFlaggedBy: null,
      documentFlaggedAt: null,
      ...overrides,
    };
    db.prepare(
      `INSERT INTO certification_record (
        cloud_id, id, certification_type, certificate_number, scope, supplier_id,
        issued_at, expires_at, status, document_status, document_issue,
        document_issue_note, document_flagged_by, document_flagged_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'cert-1',
      'iso_9001',
      'ISO-2025-14',
      'supplier',
      'sup-1',
      '2025-01-01',
      '2027-01-01',
      'valid',
      values.documentStatus as string,
      values.documentIssue as string | null,
      values.documentIssueNote as string | null,
      values.documentFlaggedBy as string | null,
      values.documentFlaggedAt as string | null,
      NOW,
      NOW,
    );
  }

  it('defaults a certificate to the accepted review state', () => {
    seedSupplier();
    db.prepare(
      `INSERT INTO certification_record (
        cloud_id, id, certification_type, certificate_number, scope, supplier_id,
        issued_at, expires_at, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'cert-1',
      'iso_9001',
      'ISO-2025-14',
      'supplier',
      'sup-1',
      '2025-01-01',
      '2027-01-01',
      'valid',
      NOW,
      NOW,
    );

    const row = db
      .prepare(
        `SELECT document_status, document_issue, document_flagged_by
         FROM certification_record WHERE cloud_id = ? AND id = ?`,
      )
      .get('cloud-1', 'cert-1') as {
      document_status: string;
      document_issue: string | null;
      document_flagged_by: string | null;
    };
    expect(row).toEqual({
      document_status: 'accepted',
      document_issue: null,
      document_flagged_by: null,
    });
  });

  it('stores the issue reason, note, reviewer, and flag time while keeping the expiry state', () => {
    seedSupplier();
    seedCertification({
      documentStatus: 'incorrect',
      documentIssue: 'wrong_supplier',
      documentIssueNote: 'Evidence names Orbit Castings.',
      documentFlaggedBy: 'acc-sam',
      documentFlaggedAt: NOW,
    });

    const row = db
      .prepare(
        `SELECT status, document_status, document_issue, document_issue_note,
                document_flagged_by, document_flagged_at
         FROM certification_record WHERE cloud_id = ? AND id = ?`,
      )
      .get('cloud-1', 'cert-1') as Record<string, string>;
    expect(row).toEqual({
      status: 'valid',
      document_status: 'incorrect',
      document_issue: 'wrong_supplier',
      document_issue_note: 'Evidence names Orbit Castings.',
      document_flagged_by: 'acc-sam',
      document_flagged_at: NOW,
    });
  });

  it('stores optional supplier Jira and Confluence backing references', () => {
    seedSupplier();
    const row = db
      .prepare(
        `SELECT jira_issue_key, confluence_page_id FROM supplier_record
         WHERE cloud_id = ? AND id = ?`,
      )
      .get('cloud-1', 'sup-1') as { jira_issue_key: string; confluence_page_id: string };
    expect(row).toEqual({ jira_issue_key: 'ACM-12', confluence_page_id: '998877' });
  });

  it('indexes the document-status filter by installation', () => {
    const indexes = db.prepare(`PRAGMA index_list("certification_record")`).all() as Array<{
      name: string;
    }>;
    expect(indexes.map((index) => index.name)).toContain('idx_certification_record_cloud_document');
  });
});
