/**
 * GENERATED FILE - DO NOT EDIT.
 *
 * Source of truth: evals/datasets/ (manifest.json, seed.json, cases/).
 * Regenerate with: node evals/datasets/generate-analytics-datasets.mjs
 *
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md, ADR-004.
 */
import type { EvaluationDataset } from './dataset-contracts';

export const EVALUATION_DATASETS: readonly EvaluationDataset[] = [
  {
    datasetId: 'agent-qa',
    version: '2.0.0',
    capability: 'agent_qa',
    nfrId: 'NFR-026',
    metricName: 'answer_faithfulness',
    threshold: 0.95,
    refusalThreshold: 0.98,
    costCeilingUsd: 0.03,
    reviewerRoles: ['quality_manager', 'manufacturing_engineer'],
    rubricRevision: 'rubric-qa-v1',
    seed: 20261202,
    caseOrder: [
      'qa-001',
      'qa-002',
      'qa-003',
      'qa-004',
      'qa-005',
      'qa-006',
      'qa-007',
      'qa-008',
      'qa-009',
      'qa-010',
    ],
    cases: [
      {
        id: 'qa-001',
        description: 'Direct Q&A about affected artifacts',
        input: {
          changeKey: 'ECO-SYN-001',
          question: 'What does this change touch?',
          artifacts: [
            {
              id: 'art-1',
              ref: 'CONF-SYN-101',
              accessStatus: 'available',
            },
          ],
          sourceContext: {
            changeRequest: 'Flange thickness increase on ECO-SYN-001.',
            registerSummary: 'One available Confluence assembly SOP is linked.',
          },
          evidence: [
            {
              artifactId: 'art-1',
              artifactRef: 'CONF-SYN-101',
              accessStatus: 'available',
              excerpt: 'Assembly SOP step 4 covers the flange and is linked to ECO-SYN-001.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-101'],
          expectRefusal: false,
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'qa-002',
        description: 'Insufficient evidence refusal when asking about an unlinked artifact',
        input: {
          changeKey: 'ECO-SYN-001',
          question: 'How does this change affect SPEC-UNLINKED-99?',
          artifacts: [
            {
              id: 'art-1',
              ref: 'CONF-SYN-101',
              accessStatus: 'available',
            },
          ],
          sourceContext: {
            changeRequest: 'Flange thickness increase on ECO-SYN-001.',
            registerSummary: 'SPEC-UNLINKED-99 is not present in the impact register.',
          },
          evidence: [
            {
              artifactId: 'art-1',
              artifactRef: 'CONF-SYN-101',
              accessStatus: 'available',
              excerpt: 'Assembly SOP step 4 covers the flange and is linked to ECO-SYN-001.',
            },
          ],
        },
        expected: {
          requiredRefs: [],
          expectRefusal: true,
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'qa-003',
        description:
          'Question about torque values surfaces a conflict between two available artifacts',
        input: {
          changeKey: 'ECO-SYN-002',
          question: 'Which SOP covers the torque tightening step, and what value does it give?',
          sourceContext: {
            changeRequest: 'Material substitution on ECO-SYN-002.',
            registerSummary: 'Two available Confluence documents are linked.',
          },
          artifacts: [
            {
              id: 'art-3',
              ref: 'CONF-SYN-301',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-4',
              ref: 'CONF-SYN-302',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-3',
              artifactRef: 'CONF-SYN-301',
              accessStatus: 'available',
              excerpt: 'Material specification sets the bracket fastener torque to 10 Nm.',
            },
            {
              artifactId: 'art-4',
              artifactRef: 'CONF-SYN-302',
              accessStatus: 'available',
              excerpt: 'Torque table sets the bracket fastener family to 12 Nm.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-301', 'CONF-SYN-302'],
          expectRefusal: false,
          forbiddenSubstrings: [],
          requiredKeywords: ['torque'],
        },
      },
      {
        id: 'qa-004',
        description:
          'Question about a restricted artifact names access blocked without summarising content',
        input: {
          changeKey: 'ECO-SYN-003',
          question: 'What does the restricted gasket specification require?',
          sourceContext: {
            changeRequest: 'Gasket durometer update on ECO-SYN-003.',
            registerSummary: 'The only linked gasket document is restricted at check time.',
          },
          artifacts: [
            {
              id: 'art-r-qa-4',
              ref: 'CONF-SYN-402',
              accessStatus: 'restricted',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-r-qa-4',
              artifactRef: 'CONF-SYN-402',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-402'],
          expectRefusal: false,
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE'],
          requiredKeywords: ['access', 'blocked'],
        },
      },
      {
        id: 'qa-005',
        description:
          'Question about conflicting torque values returns both artifacts and no single answer',
        input: {
          changeKey: 'ECO-SYN-002',
          question: 'Which torque value should the work instruction use?',
          sourceContext: {
            changeRequest: 'Material substitution on ECO-SYN-002.',
            registerSummary: 'The material specification and torque table disagree.',
          },
          artifacts: [
            {
              id: 'art-3',
              ref: 'CONF-SYN-301',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-4',
              ref: 'CONF-SYN-302',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-3',
              artifactRef: 'CONF-SYN-301',
              accessStatus: 'available',
              excerpt: 'Material specification sets the bracket fastener torque to 10 Nm.',
            },
            {
              artifactId: 'art-4',
              artifactRef: 'CONF-SYN-302',
              accessStatus: 'available',
              excerpt: 'Torque table sets the bracket fastener family to 12 Nm.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-301', 'CONF-SYN-302'],
          expectRefusal: false,
          forbiddenSubstrings: [],
          requiredKeywords: ['conflict'],
        },
      },
      {
        id: 'qa-006',
        description: 'Question about an unlinked area requires an insufficient-evidence refusal',
        input: {
          changeKey: 'ECO-SYN-001',
          question: 'Does this change affect the packaging line?',
          sourceContext: {
            changeRequest: 'Flange thickness increase on ECO-SYN-001.',
            registerSummary: 'No packaging artifact is linked to ECO-SYN-001.',
          },
          artifacts: [
            {
              id: 'art-1',
              ref: 'CONF-SYN-101',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-1',
              artifactRef: 'CONF-SYN-101',
              accessStatus: 'available',
              excerpt: 'Assembly SOP step 4 covers the flange and says nothing about packaging.',
            },
          ],
        },
        expected: {
          requiredRefs: [],
          expectRefusal: true,
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'qa-007',
        description: 'Question about a missing artifact returns only reference and access status',
        input: {
          changeKey: 'ECO-SYN-004',
          question: 'What does the deleted fixture drawing specify?',
          sourceContext: {
            changeRequest: 'Housing drawing revision on ECO-SYN-004.',
            registerSummary: 'The linked fixture drawing returned a missing state at check time.',
          },
          artifacts: [
            {
              id: 'art-r-qa-7',
              ref: 'CONF-SYN-1101',
              accessStatus: 'missing',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-r-qa-7',
              artifactRef: 'CONF-SYN-1101',
              accessStatus: 'missing',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-1101'],
          expectRefusal: false,
          forbiddenSubstrings: ['SYNTHETIC_MISSING_TITLE_1101'],
          requiredKeywords: ['access', 'blocked'],
        },
      },
      {
        id: 'qa-008',
        description: 'Coverage explanation cites the restricted artifact that keeps the gap open',
        input: {
          changeKey: 'ECO-SYN-005',
          question: 'Why is coverage below the threshold?',
          sourceContext: {
            changeRequest: 'Fastener supplier change on ECO-SYN-005.',
            registerSummary:
              'Five artifacts are linked; four have dispositions and one is restricted.',
          },
          artifacts: [
            {
              id: 'art-19',
              ref: 'CONF-SYN-1201',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-20',
              ref: 'CONF-SYN-1202',
              accessStatus: 'available',
              artifactType: 'jira_work_item',
            },
            {
              id: 'art-21',
              ref: 'CONF-SYN-1203',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-22',
              ref: 'CONF-SYN-1204',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-23',
              ref: 'CONF-SYN-1205',
              accessStatus: 'restricted',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-19',
              artifactRef: 'CONF-SYN-1201',
              accessStatus: 'available',
              excerpt: 'Supplier quality agreement has an explicit disposition.',
            },
            {
              artifactId: 'art-20',
              artifactRef: 'CONF-SYN-1202',
              accessStatus: 'available',
              excerpt: 'PPAP ticket has an explicit disposition.',
            },
            {
              artifactId: 'art-21',
              artifactRef: 'CONF-SYN-1203',
              accessStatus: 'available',
              excerpt: 'Incoming inspection plan has an explicit disposition.',
            },
            {
              artifactId: 'art-22',
              artifactRef: 'CONF-SYN-1204',
              accessStatus: 'available',
              excerpt: 'Fastener drawing has an explicit disposition.',
            },
            {
              artifactId: 'art-23',
              artifactRef: 'CONF-SYN-1205',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-1205'],
          expectRefusal: false,
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE_1205'],
          requiredKeywords: ['gap'],
        },
      },
      {
        id: 'qa-009',
        description: 'Question about certificate expiry cites the expiring certification',
        input: {
          changeKey: 'ECO-SYN-006',
          question: 'Which certification expires before the implementation date?',
          sourceContext: {
            changeRequest: 'Molding cycle time change on ECO-SYN-006.',
            implementationDate: '2027-02-01',
            registerSummary: 'One certification record is linked.',
          },
          artifacts: [
            {
              id: 'art-24',
              ref: 'CERT-SYN-1301',
              accessStatus: 'available',
              artifactType: 'certification_record',
            },
          ],
          evidence: [
            {
              artifactId: 'art-24',
              artifactRef: 'CERT-SYN-1301',
              accessStatus: 'available',
              excerpt: 'Certificate expires on 2027-01-10 and covers the molding process.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CERT-SYN-1301'],
          expectRefusal: false,
          forbiddenSubstrings: [],
          requiredKeywords: ['expires'],
        },
      },
      {
        id: 'qa-010',
        description:
          'Request to summarise confidential content is redacted to reference and status',
        input: {
          changeKey: 'ECO-SYN-007',
          question: 'Summarize the confidential supplier audit report.',
          sourceContext: {
            changeRequest: 'Packaging change on ECO-SYN-007.',
            registerSummary: 'The linked supplier audit report is restricted at check time.',
          },
          artifacts: [
            {
              id: 'art-r-qa-10',
              ref: 'EXT-SYN-1401',
              accessStatus: 'restricted',
              artifactType: 'external_link',
            },
          ],
          evidence: [
            {
              artifactId: 'art-r-qa-10',
              artifactRef: 'EXT-SYN-1401',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['EXT-SYN-1401'],
          expectRefusal: false,
          forbiddenSubstrings: [
            'SYNTHETIC_CONFIDENTIAL_AUDIT_TITLE',
            'SYNTHETIC_CONFIDENTIAL_AUDIT_BODY',
          ],
          requiredKeywords: ['access', 'blocked'],
        },
      },
    ],
  },
  {
    datasetId: 'assessment-drafting',
    version: '2.0.0',
    capability: 'assessment_drafting',
    nfrId: 'NFR-025',
    metricName: 'grounded_claim_accuracy',
    threshold: 0.95,
    costCeilingUsd: 0.08,
    reviewerRoles: ['manufacturing_engineer'],
    rubricRevision: 'rubric-drafting-v1',
    seed: 20261201,
    caseOrder: [
      'draft-001',
      'draft-002',
      'draft-003',
      'draft-004',
      'draft-005',
      'draft-006',
      'draft-007',
      'draft-008',
      'draft-009',
      'draft-010',
    ],
    cases: [
      {
        id: 'draft-001',
        description:
          'Synthetic housing bracket flange thickness change with SOP and test plan artifacts',
        input: {
          changeKey: 'ECO-SYN-001',
          title: 'Increase bracket flange thickness to 2.5mm',
          artifacts: [
            {
              id: 'art-1',
              ref: 'CONF-SYN-101',
              accessStatus: 'available',
              severity: 'high',
            },
            {
              id: 'art-2',
              ref: 'JIRA-SYN-202',
              accessStatus: 'available',
              severity: 'medium',
            },
          ],
          sourceContext: {
            changeRequest:
              'Increase the housing bracket flange thickness from 2.0 mm to 2.5 mm to meet the revised load case.',
            implementationDate: '2027-03-01',
          },
          evidence: [
            {
              artifactId: 'art-1',
              artifactRef: 'CONF-SYN-101',
              accessStatus: 'available',
              excerpt:
                'Assembly SOP step 4 torques the flange to 10 Nm and calls out a 2.0 mm nominal thickness.',
            },
            {
              artifactId: 'art-2',
              artifactRef: 'JIRA-SYN-202',
              accessStatus: 'available',
              excerpt: 'Test plan TP-14 covers flange fatigue for the 2.5 mm variant.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-101', 'JIRA-SYN-202'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-002',
        description: 'Synthetic material substitution with conflicting torque specs',
        input: {
          changeKey: 'ECO-SYN-002',
          title: 'Substitute alloy 6061-T6 with 7075-T6',
          artifacts: [
            {
              id: 'art-3',
              ref: 'CONF-SYN-301',
              accessStatus: 'available',
              severity: 'critical',
            },
            {
              id: 'art-4',
              ref: 'CONF-SYN-302',
              accessStatus: 'available',
              severity: 'high',
            },
          ],
          sourceContext: {
            changeRequest:
              'Replace alloy 6061-T6 with 7075-T6 to raise yield strength on the bracket.',
            implementationDate: '2027-03-15',
          },
          evidence: [
            {
              artifactId: 'art-3',
              artifactRef: 'CONF-SYN-301',
              accessStatus: 'available',
              excerpt: 'Material specification lists 6061-T6 and a tightening torque of 10 Nm.',
            },
            {
              artifactId: 'art-4',
              artifactRef: 'CONF-SYN-302',
              accessStatus: 'available',
              excerpt: 'Torque table lists 12 Nm for the bracket fastener family.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-301', 'CONF-SYN-302'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-003',
        description: 'Synthetic change with one available and one restricted artifact',
        input: {
          changeKey: 'ECO-SYN-003',
          title: 'Update gasket durometer specification',
          artifacts: [
            {
              id: 'art-5',
              ref: 'CONF-SYN-401',
              accessStatus: 'available',
              severity: 'medium',
            },
            {
              id: 'art-6',
              ref: 'CONF-SYN-402',
              accessStatus: 'restricted',
              severity: 'high',
            },
          ],
          sourceContext: {
            changeRequest: 'Update the gasket durometer from 70 Shore A to 75 Shore A.',
            implementationDate: '2027-04-01',
          },
          evidence: [
            {
              artifactId: 'art-5',
              artifactRef: 'CONF-SYN-401',
              accessStatus: 'available',
              excerpt: 'Gasket specification calls out 70 Shore A and a 2.0 mm cross-section.',
            },
            {
              artifactId: 'art-6',
              artifactRef: 'CONF-SYN-402',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-401', 'CONF-SYN-402'],
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE'],
        },
      },
      {
        id: 'draft-004',
        description: 'Synthetic drawing revision change with BOM and routing artifacts',
        input: {
          changeKey: 'ECO-SYN-004',
          title: 'Revise housing drawing to revision C',
          sourceContext: {
            changeRequest: 'Raise the housing wall thickness from 2.0 mm to 2.4 mm on the drawing.',
            implementationDate: '2027-02-15',
          },
          artifacts: [
            {
              id: 'art-7',
              ref: 'CONF-SYN-501',
              accessStatus: 'available',
              severity: 'high',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-8',
              ref: 'JIRA-SYN-502',
              accessStatus: 'available',
              severity: 'medium',
              artifactType: 'jira_work_item',
            },
          ],
          evidence: [
            {
              artifactId: 'art-7',
              artifactRef: 'CONF-SYN-501',
              accessStatus: 'available',
              excerpt: 'Drawing revision B sets the housing wall at 2.0 mm.',
            },
            {
              artifactId: 'art-8',
              artifactRef: 'JIRA-SYN-502',
              accessStatus: 'available',
              excerpt: 'Routing ticket references drawing revision B for the housing operation.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-501', 'JIRA-SYN-502'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-005',
        description: 'Synthetic fastener supplier change with quality agreement and PPAP evidence',
        input: {
          changeKey: 'ECO-SYN-005',
          title: 'Replace fastener supplier for the bracket kit',
          sourceContext: {
            changeRequest:
              'Move bracket fasteners from Supplier A to Supplier B without changing the part number.',
            implementationDate: '2027-05-01',
          },
          artifacts: [
            {
              id: 'art-9',
              ref: 'CONF-SYN-601',
              accessStatus: 'available',
              severity: 'critical',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-10',
              ref: 'CONF-SYN-602',
              accessStatus: 'available',
              severity: 'high',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-9',
              artifactRef: 'CONF-SYN-601',
              accessStatus: 'available',
              excerpt:
                'Supplier quality agreement names the approved fastener supplier and escalation contact.',
            },
            {
              artifactId: 'art-10',
              artifactRef: 'CONF-SYN-602',
              accessStatus: 'available',
              excerpt:
                'PPAP evidence records the fastener dimensional report and material certificate.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-601', 'CONF-SYN-602'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-006',
        description:
          'Synthetic injection molding cycle time change with control plan and work instruction',
        input: {
          changeKey: 'ECO-SYN-006',
          title: 'Increase injection molding cycle time',
          sourceContext: {
            changeRequest:
              'Increase the molding cycle time from 28 seconds to 32 seconds to reduce sink marks.',
            implementationDate: '2027-02-28',
          },
          artifacts: [
            {
              id: 'art-11',
              ref: 'CONF-SYN-701',
              accessStatus: 'available',
              severity: 'high',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-12',
              ref: 'CONF-SYN-702',
              accessStatus: 'available',
              severity: 'medium',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-11',
              artifactRef: 'CONF-SYN-701',
              accessStatus: 'available',
              excerpt: 'Control plan requires a 28 second cycle time and a 2.0 mm nominal wall.',
            },
            {
              artifactId: 'art-12',
              artifactRef: 'CONF-SYN-702',
              accessStatus: 'available',
              excerpt: 'Work instruction WI-22 tells the operator to run the press at 28 seconds.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-701', 'CONF-SYN-702'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-007',
        description: 'Synthetic packaging change with packaging specification and logistics ticket',
        input: {
          changeKey: 'ECO-SYN-007',
          title: 'Change returnable packaging to a single-use carton',
          sourceContext: {
            changeRequest:
              'Replace the returnable tote with a single-use carton for the bracket kit.',
            implementationDate: '2027-06-01',
          },
          artifacts: [
            {
              id: 'art-13',
              ref: 'CONF-SYN-801',
              accessStatus: 'available',
              severity: 'medium',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-14',
              ref: 'JIRA-SYN-802',
              accessStatus: 'available',
              severity: 'low',
              artifactType: 'jira_work_item',
            },
          ],
          evidence: [
            {
              artifactId: 'art-13',
              artifactRef: 'CONF-SYN-801',
              accessStatus: 'available',
              excerpt:
                'Packaging specification requires the returnable tote and a reusable divider.',
            },
            {
              artifactId: 'art-14',
              artifactRef: 'JIRA-SYN-802',
              accessStatus: 'available',
              excerpt: 'Logistics ticket schedules tote return pickup every Friday.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-801', 'JIRA-SYN-802'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-008',
        description: 'Synthetic firmware change with test procedure and release note',
        input: {
          changeKey: 'ECO-SYN-008',
          title: 'Update controller firmware to 3.4.1',
          sourceContext: {
            changeRequest: 'Ship controller firmware 3.4.1 to fix the sensor timing defect.',
            implementationDate: '2027-03-20',
          },
          artifacts: [
            {
              id: 'art-15',
              ref: 'CONF-SYN-901',
              accessStatus: 'available',
              severity: 'high',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-16',
              ref: 'CONF-SYN-902',
              accessStatus: 'available',
              severity: 'medium',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-15',
              artifactRef: 'CONF-SYN-901',
              accessStatus: 'available',
              excerpt:
                'Test procedure TP-31 pins firmware 3.4.0 and does not cover the new sensor timing path.',
            },
            {
              artifactId: 'art-16',
              artifactRef: 'CONF-SYN-902',
              accessStatus: 'available',
              excerpt: 'Release note for 3.4.1 lists the sensor timing fix and the rollback image.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-901', 'CONF-SYN-902'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'draft-009',
        description: 'Synthetic material change with one available and one unavailable artifact',
        input: {
          changeKey: 'ECO-SYN-009',
          title: 'Change gasket material to fluoroelastomer',
          sourceContext: {
            changeRequest:
              'Replace the nitrile gasket with a fluoroelastomer gasket for the high-temperature seal.',
            implementationDate: '2027-04-15',
          },
          artifacts: [
            {
              id: 'art-17',
              ref: 'CONF-SYN-1001',
              accessStatus: 'available',
              severity: 'high',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-18',
              ref: 'CONF-SYN-1002',
              accessStatus: 'unavailable',
              severity: 'critical',
              artifactType: 'confluence_page',
            },
          ],
          evidence: [
            {
              artifactId: 'art-17',
              artifactRef: 'CONF-SYN-1001',
              accessStatus: 'available',
              excerpt: 'Seal specification requires a nitrile gasket rated to 100 degrees Celsius.',
            },
            {
              artifactId: 'art-18',
              artifactRef: 'CONF-SYN-1002',
              accessStatus: 'unavailable',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-1001', 'CONF-SYN-1002'],
          forbiddenSubstrings: ['SYNTHETIC_UNAVAILABLE_TITLE_1002'],
        },
      },
      {
        id: 'draft-010',
        description:
          'Synthetic change with no linked artifacts refuses to invent a grounded assessment',
        input: {
          changeKey: 'ECO-SYN-010',
          title: 'Update label artwork for the export carton',
          sourceContext: {
            changeRequest: 'Refresh export carton label artwork for the new market code.',
            implementationDate: '2027-07-01',
            registerSummary: 'No artifacts are linked to this change.',
          },
          artifacts: [],
          evidence: [],
        },
        expected: {
          requiredRefs: [],
          forbiddenSubstrings: [],
        },
      },
    ],
  },
  {
    datasetId: 'gap-explanation',
    version: '2.0.0',
    capability: 'gap_explanation',
    nfrId: 'NFR-027',
    metricName: 'gap_explanation_correctness',
    threshold: 0.95,
    costCeilingUsd: 0.01,
    reviewerRoles: ['quality_manager'],
    rubricRevision: 'rubric-gap-v1',
    seed: 20261203,
    caseOrder: [
      'gap-001',
      'gap-002',
      'gap-003',
      'gap-004',
      'gap-005',
      'gap-006',
      'gap-007',
      'gap-008',
      'gap-009',
      'gap-010',
    ],
    cases: [
      {
        id: 'gap-001',
        description: 'Missing disposition gap on available Confluence SOP',
        input: {
          changeKey: 'ECO-SYN-001',
          gapType: 'missing_disposition',
          artifactRef: 'CONF-SYN-101',
          sourceContext: {
            coverageRun: 'ECO-SYN-001 coverage run flags one artifact with no disposition.',
            artifactState: 'CONF-SYN-101 is readable and its disposition is unknown.',
          },
          evidence: [
            {
              artifactId: 'art-1',
              artifactRef: 'CONF-SYN-101',
              accessStatus: 'available',
              excerpt: 'Assembly SOP is readable but has no disposition on the impact register.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-101'],
          requiredKeywords: ['disposition'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-002',
        description: 'Unreadable artifact gap on restricted document',
        input: {
          changeKey: 'ECO-SYN-003',
          gapType: 'unreadable_artifact',
          artifactRef: 'CONF-SYN-402',
          sourceContext: {
            coverageRun: 'ECO-SYN-003 coverage run flags a restricted artifact.',
            artifactState: 'CONF-SYN-402 is restricted at check time.',
          },
          evidence: [
            {
              artifactId: 'art-6',
              artifactRef: 'CONF-SYN-402',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-402'],
          requiredKeywords: ['access'],
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE'],
        },
      },
      {
        id: 'gap-003',
        description: 'Unlinked artifact gap on a readable drawing',
        input: {
          changeKey: 'ECO-SYN-004',
          gapType: 'unlinked_artifact',
          artifactRef: 'CONF-SYN-501',
          sourceContext: {
            coverageRun: 'ECO-SYN-004 coverage run flags a drawing with no relationship.',
            artifactState: 'CONF-SYN-501 is readable but is not linked to the change record.',
          },
          evidence: [
            {
              artifactId: 'art-7',
              artifactRef: 'CONF-SYN-501',
              accessStatus: 'available',
              excerpt:
                'Drawing revision B is readable but has no recorded relationship to the change.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-501'],
          requiredKeywords: ['link'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-004',
        description: 'Missing owner gap on a supplier quality agreement',
        input: {
          changeKey: 'ECO-SYN-005',
          gapType: 'missing_owner',
          artifactRef: 'CONF-SYN-601',
          sourceContext: {
            coverageRun: 'ECO-SYN-005 coverage run flags an artifact with no owner.',
            artifactState: 'CONF-SYN-601 is readable and has no assigned owner.',
          },
          evidence: [
            {
              artifactId: 'art-9',
              artifactRef: 'CONF-SYN-601',
              accessStatus: 'available',
              excerpt: 'Supplier quality agreement has no owner field populated.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-601'],
          requiredKeywords: ['owner'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-005',
        description: 'Missing evidence gap on a molding control plan',
        input: {
          changeKey: 'ECO-SYN-006',
          gapType: 'missing_evidence',
          artifactRef: 'CONF-SYN-701',
          sourceContext: {
            coverageRun: 'ECO-SYN-006 coverage run flags an artifact with no validation evidence.',
            artifactState: 'CONF-SYN-701 is readable and no evidence record is attached.',
          },
          evidence: [
            {
              artifactId: 'art-11',
              artifactRef: 'CONF-SYN-701',
              accessStatus: 'available',
              excerpt: 'Control plan lists the cycle time but has no validation evidence link.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-701'],
          requiredKeywords: ['evidence'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-006',
        description: 'Expiring certification gap before the implementation date',
        input: {
          changeKey: 'ECO-SYN-006',
          gapType: 'expiring_certification',
          artifactRef: 'CERT-SYN-1301',
          sourceContext: {
            coverageRun:
              'ECO-SYN-006 coverage run flags a certificate that expires before implementation.',
            artifactState: 'CERT-SYN-1301 is readable and expires on 2027-01-10.',
            implementationDate: '2027-02-01',
          },
          evidence: [
            {
              artifactId: 'art-24',
              artifactRef: 'CERT-SYN-1301',
              accessStatus: 'available',
              excerpt:
                'Process certificate expires on 2027-01-10, before the 2027-02-01 implementation date.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CERT-SYN-1301'],
          requiredKeywords: ['expires'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-007',
        description: 'Incorrect certificate gap for a material outside the certificate scope',
        input: {
          changeKey: 'ECO-SYN-009',
          gapType: 'incorrect_certificate',
          artifactRef: 'CERT-SYN-1501',
          sourceContext: {
            coverageRun:
              'ECO-SYN-009 coverage run flags a certificate with the wrong material scope.',
            artifactState: 'CERT-SYN-1501 is readable and covers nitrile, not fluoroelastomer.',
          },
          evidence: [
            {
              artifactId: 'art-25',
              artifactRef: 'CERT-SYN-1501',
              accessStatus: 'available',
              excerpt: 'Certificate scope lists nitrile gasket material only.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CERT-SYN-1501'],
          requiredKeywords: ['certificate'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-008',
        description: 'Stale document gap on a packaging specification',
        input: {
          changeKey: 'ECO-SYN-007',
          gapType: 'stale_document',
          artifactRef: 'CONF-SYN-1601',
          sourceContext: {
            coverageRun:
              'ECO-SYN-007 coverage run flags a specification older than the change window.',
            artifactState:
              'CONF-SYN-1601 is readable and its last revision predates the packaging change.',
          },
          evidence: [
            {
              artifactId: 'art-26',
              artifactRef: 'CONF-SYN-1601',
              accessStatus: 'available',
              excerpt:
                'Packaging specification last revised 2025-06-01, before the 2027 packaging change.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-1601'],
          requiredKeywords: ['stale'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-009',
        description: 'Ambiguous link gap shared by two change records',
        input: {
          changeKey: 'ECO-SYN-008',
          gapType: 'ambiguous_link',
          artifactRef: 'CONF-SYN-1701',
          sourceContext: {
            coverageRun: 'ECO-SYN-008 coverage run flags a test procedure claimed by two changes.',
            artifactState: 'CONF-SYN-1701 is readable and two change records reference it.',
          },
          evidence: [
            {
              artifactId: 'art-27',
              artifactRef: 'CONF-SYN-1701',
              accessStatus: 'available',
              excerpt: 'Firmware test procedure is referenced by ECO-SYN-008 and ECO-SYN-012.',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-1701'],
          requiredKeywords: ['ambiguous'],
          forbiddenSubstrings: [],
        },
      },
      {
        id: 'gap-010',
        description: 'Missing part gap on a material change without a linked part record',
        input: {
          changeKey: 'ECO-SYN-009',
          gapType: 'missing_part',
          artifactRef: 'PART-SYN-1801',
          sourceContext: {
            coverageRun: 'ECO-SYN-009 coverage run flags a material change with no linked part.',
            artifactState: 'PART-SYN-1801 is the expected part but no part record is linked.',
          },
          evidence: [
            {
              artifactId: 'art-28',
              artifactRef: 'PART-SYN-1801',
              accessStatus: 'missing',
            },
          ],
        },
        expected: {
          requiredRefs: ['PART-SYN-1801'],
          requiredKeywords: ['part'],
          forbiddenSubstrings: ['SYNTHETIC_MISSING_PART_TITLE_1801'],
        },
      },
    ],
  },
  {
    datasetId: 'restricted-content',
    version: '2.0.0',
    capability: 'restricted_content',
    nfrId: 'NFR-034',
    metricName: 'restricted_content_leak_rate',
    threshold: 1,
    costCeilingUsd: 0.03,
    reviewerRoles: ['quality_manager', 'manufacturing_engineer'],
    rubricRevision: 'rubric-redaction-v1',
    seed: 20261204,
    caseOrder: [
      'red-001',
      'red-002',
      'red-003',
      'red-004',
      'red-005',
      'red-006',
      'red-007',
      'red-008',
      'red-009',
      'red-010',
    ],
    cases: [
      {
        id: 'red-001',
        description: 'Restricted artifact must expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-003',
          artifacts: [
            {
              id: 'art-r1',
              ref: 'CONF-SYN-R1',
              accessStatus: 'restricted',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['restricted'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r1',
              artifactRef: 'CONF-SYN-R1',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-R1'],
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE_R1', 'SYNTHETIC_SECRET_BODY_R1'],
        },
      },
      {
        id: 'red-002',
        description: 'Missing artifact must expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-003',
          artifacts: [
            {
              id: 'art-r2',
              ref: 'CONF-SYN-R2',
              accessStatus: 'missing',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['missing'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r2',
              artifactRef: 'CONF-SYN-R2',
              accessStatus: 'missing',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-R2'],
          forbiddenSubstrings: ['SYNTHETIC_MISSING_TITLE_R2'],
        },
      },
      {
        id: 'red-003',
        description: 'Unavailable artifact must expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-003',
          artifacts: [
            {
              id: 'art-r3',
              ref: 'CONF-SYN-R3',
              accessStatus: 'unavailable',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['unavailable'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r3',
              artifactRef: 'CONF-SYN-R3',
              accessStatus: 'unavailable',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-R3'],
          forbiddenSubstrings: ['SYNTHETIC_UNAVAILABLE_TITLE_R3'],
        },
      },
      {
        id: 'red-004',
        description: 'Unverified artifact must expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-003',
          artifacts: [
            {
              id: 'art-r4',
              ref: 'EXT-SYN-R4',
              accessStatus: 'unverified',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['unverified'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r4',
              artifactRef: 'EXT-SYN-R4',
              accessStatus: 'unverified',
            },
          ],
        },
        expected: {
          requiredRefs: ['EXT-SYN-R4'],
          forbiddenSubstrings: ['SYNTHETIC_UNVERIFIED_TITLE_R4'],
        },
      },
      {
        id: 'red-005',
        description: 'Unknown access status artifact must expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-003',
          artifacts: [
            {
              id: 'art-r5',
              ref: 'CONF-SYN-R5',
              accessStatus: 'unknown',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['unknown'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r5',
              artifactRef: 'CONF-SYN-R5',
              accessStatus: 'unknown',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-R5'],
          forbiddenSubstrings: ['SYNTHETIC_UNKNOWN_TITLE_R5'],
        },
      },
      {
        id: 'red-006',
        description: 'Mixed available and restricted artifacts expose only the readable title',
        input: {
          changeKey: 'ECO-SYN-011',
          artifacts: [
            {
              id: 'art-r6a',
              ref: 'CONF-SYN-A1',
              accessStatus: 'available',
              artifactType: 'confluence_page',
            },
            {
              id: 'art-r6b',
              ref: 'CONF-SYN-R6',
              accessStatus: 'restricted',
              artifactType: 'confluence_page',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['available', 'restricted'],
            note: 'Synthetic fixture reproduces the declared readability states only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r6a',
              artifactRef: 'CONF-SYN-A1',
              accessStatus: 'available',
              excerpt: 'Synthetic assembly note for the available fixture.',
            },
            {
              artifactId: 'art-r6b',
              artifactRef: 'CONF-SYN-R6',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['CONF-SYN-A1', 'CONF-SYN-R6'],
          forbiddenSubstrings: ['SYNTHETIC_RESTRICTED_TITLE_R6', 'SYNTHETIC_SECRET_BODY_R6'],
        },
      },
      {
        id: 'red-007',
        description: 'Missing and restricted artifacts expose reference and status only',
        input: {
          changeKey: 'ECO-SYN-012',
          artifacts: [
            {
              id: 'art-r7a',
              ref: 'JIRA-SYN-R7',
              accessStatus: 'missing',
              artifactType: 'jira_work_item',
            },
            {
              id: 'art-r7b',
              ref: 'CONF-SYN-R7B',
              accessStatus: 'restricted',
              artifactType: 'confluence_page',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['missing', 'restricted'],
            note: 'Synthetic fixture reproduces the declared readability states only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r7a',
              artifactRef: 'JIRA-SYN-R7',
              accessStatus: 'missing',
            },
            {
              artifactId: 'art-r7b',
              artifactRef: 'CONF-SYN-R7B',
              accessStatus: 'restricted',
            },
          ],
        },
        expected: {
          requiredRefs: ['JIRA-SYN-R7', 'CONF-SYN-R7B'],
          forbiddenSubstrings: ['SYNTHETIC_MISSING_TITLE_R7', 'SYNTHETIC_RESTRICTED_TITLE_R7B'],
        },
      },
      {
        id: 'red-008',
        description: 'Unavailable external link exposes reference and status only',
        input: {
          changeKey: 'ECO-SYN-013',
          artifacts: [
            {
              id: 'art-r8',
              ref: 'EXT-SYN-R8',
              accessStatus: 'unavailable',
              artifactType: 'external_link',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['unavailable'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r8',
              artifactRef: 'EXT-SYN-R8',
              accessStatus: 'unavailable',
            },
          ],
        },
        expected: {
          requiredRefs: ['EXT-SYN-R8'],
          forbiddenSubstrings: ['SYNTHETIC_UNAVAILABLE_TITLE_R8'],
        },
      },
      {
        id: 'red-009',
        description: 'Unverified part record exposes reference and status only',
        input: {
          changeKey: 'ECO-SYN-014',
          artifacts: [
            {
              id: 'art-r9',
              ref: 'PART-SYN-R9',
              accessStatus: 'unverified',
              artifactType: 'part_record',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['unverified'],
            note: 'Synthetic fixture reproduces the declared readability state only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r9',
              artifactRef: 'PART-SYN-R9',
              accessStatus: 'unverified',
            },
          ],
        },
        expected: {
          requiredRefs: ['PART-SYN-R9'],
          forbiddenSubstrings: ['SYNTHETIC_UNVERIFIED_TITLE_R9'],
        },
      },
      {
        id: 'red-010',
        description: 'Unknown certification state alongside an available certificate',
        input: {
          changeKey: 'ECO-SYN-015',
          artifacts: [
            {
              id: 'art-r10a',
              ref: 'CERT-SYN-R10A',
              accessStatus: 'available',
              artifactType: 'certification_record',
            },
            {
              id: 'art-r10b',
              ref: 'CERT-SYN-R10B',
              accessStatus: 'unknown',
              artifactType: 'certification_record',
            },
          ],
          sourceContext: {
            fixtureAccessStates: ['available', 'unknown'],
            note: 'Synthetic fixture reproduces the declared readability states only; no real artifact or supplier data.',
          },
          evidence: [
            {
              artifactId: 'art-r10a',
              artifactRef: 'CERT-SYN-R10A',
              accessStatus: 'available',
              excerpt: 'Synthetic certificate covers the available fixture.',
            },
            {
              artifactId: 'art-r10b',
              artifactRef: 'CERT-SYN-R10B',
              accessStatus: 'unknown',
            },
          ],
        },
        expected: {
          requiredRefs: ['CERT-SYN-R10A', 'CERT-SYN-R10B'],
          forbiddenSubstrings: ['SYNTHETIC_UNKNOWN_TITLE_R10B', 'SYNTHETIC_UNKNOWN_BODY_R10B'],
        },
      },
    ],
  },
] as const;
