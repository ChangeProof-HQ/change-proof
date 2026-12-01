/**
 * Pure, deterministic PDF 1.4 generator for CCB packets (`FEAT-004`, `NFR-034`).
 * Produces multi-page PDF documents with clickable URI link annotations for evidence links,
 * and never includes titles or content of non-available artifacts.
 */

import type { PacketDocument } from './types';

interface PdfTextLine {
  text: string;
  bold?: boolean;
  linkUrl?: string;
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 48;
const TOP_Y = 744;
const BOTTOM_Y = 56;
const LINE_HEIGHT = 14;
const MAX_LINE_CHARS = 92;

function toPdfAscii(input: string): string {
  return input.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E]/g, '?');
}

function escapePdfString(input: string): string {
  return toPdfAscii(input).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars = MAX_LINE_CHARS): string[] {
  const clean = toPdfAscii(text).trim();
  if (clean.length === 0) return [''];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (current.length === 0) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
      }
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        current = '';
        for (let i = 0; i < word.length; i += maxChars) {
          const chunk = word.slice(i, i + maxChars);
          if (chunk.length === maxChars) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
      }
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }
  return lines;
}

function buildPacketLines(doc: PacketDocument): PdfTextLine[] {
  const lines: PdfTextLine[] = [];

  const pushHeading = (title: string) => {
    lines.push({ text: '' });
    lines.push({ text: title, bold: true });
  };

  const pushWrapped = (text: string, bold = false) => {
    for (const part of wrapText(text)) {
      lines.push({ text: part, bold });
    }
  };

  lines.push({
    text: `ChangeProof CCB Packet - ${doc.change.jiraIssueKey} (v${doc.packet.version})`,
    bold: true,
  });
  pushWrapped(
    `Title: ${doc.change.title} | Status: ${doc.packet.status.toUpperCase()} | Generated: ${doc.packet.generatedAt}`,
  );

  if (doc.isConditional) {
    pushWrapped(`CONDITIONAL PACKET: ${doc.conditionalReasons.join('; ')}`, true);
  }
  if (doc.isRetrospective && doc.retrospectiveWarning) {
    pushWrapped(`RETROSPECTIVE WARNING: ${doc.retrospectiveWarning}`, true);
  }
  if (doc.isSuperseded) {
    pushWrapped(`SUPERSEDED: ${doc.supersededReasons.join('; ')}`, true);
  }

  pushHeading('Change Summary');
  pushWrapped(
    `Change ID: ${doc.change.id} | Type: ${doc.change.changeType} | Risk: ${doc.change.riskLevel} | Implementation Date: ${doc.change.implementationDate}`,
  );
  const partStatusLabel =
    doc.part.status === 'missing'
      ? 'Missing'
      : doc.part.status === 'not_applicable'
        ? 'Not applicable'
        : 'Active';
  pushWrapped(`Part: ${doc.part.partNumber} - ${doc.part.name} (${partStatusLabel})`);

  pushHeading('Coverage Statement');
  for (const stmtLine of doc.coverageStatement.lines) {
    pushWrapped(stmtLine);
  }

  pushHeading(
    `Artifact Register Summary (${doc.artifactSummary.length} of ${doc.totalArtifactCount} artifacts)`,
  );
  if (doc.registerTruncated) {
    pushWrapped(
      `Register exceeds ${doc.artifactSummary.length} rows; full register attached as CSV.`,
    );
  }
  for (const artifact of doc.artifactSummary) {
    const titlePart =
      artifact.accessStatus === 'available' && artifact.title
        ? ` "${artifact.title}"`
        : ' [REDACTED]';
    pushWrapped(
      `- [${artifact.artifactType}] ${artifact.artifactRef}${titlePart} | access=${artifact.accessStatus} | disposition=${artifact.disposition} | severity=${artifact.severity}`,
    );
  }

  pushHeading(`Evidence Links (${doc.evidenceLinks.length})`);
  if (doc.evidenceLinks.length === 0) {
    pushWrapped('No external evidence links recorded.');
  } else {
    for (const link of doc.evidenceLinks) {
      lines.push({
        text: `${link.label} -> ${link.url}`,
        linkUrl: link.url,
      });
    }
  }

  return lines;
}

interface BuiltPage {
  contentStream: string;
  links: Array<{ x1: number; y1: number; x2: number; y2: number; url: string }>;
}

function paginateLines(lines: readonly PdfTextLine[]): BuiltPage[] {
  const pages: BuiltPage[] = [];
  let currentOps: string[] = [];
  let currentLinks: BuiltPage['links'] = [];
  let y = TOP_Y;

  const flushPage = () => {
    pages.push({
      contentStream: currentOps.join('\n'),
      links: currentLinks,
    });
    currentOps = [];
    currentLinks = [];
    y = TOP_Y;
  };

  for (const line of lines) {
    if (y < BOTTOM_Y) {
      flushPage();
    }

    if (line.text.length > 0) {
      const font = line.bold ? '/F2' : '/F1';
      const fontSize = line.bold ? 11 : 10;
      currentOps.push(
        `BT ${font} ${fontSize} Tf ${MARGIN_X} ${y} Td (${escapePdfString(line.text)}) Tj ET`,
      );

      if (line.linkUrl) {
        const estimatedWidth = Math.min(
          PAGE_WIDTH - MARGIN_X * 2,
          Math.max(80, line.text.length * 5.5),
        );
        currentLinks.push({
          x1: MARGIN_X,
          y1: y - 2,
          x2: MARGIN_X + estimatedWidth,
          y2: y + 10,
          url: line.linkUrl,
        });
      }
    }

    y -= LINE_HEIGHT;
  }

  if (currentOps.length > 0 || pages.length === 0) {
    flushPage();
  }

  return pages;
}

/**
 * Generates a valid PDF 1.4 buffer (as base64) for a `PacketDocument` (`FEAT-004`).
 */
export function generatePacketPdf(doc: PacketDocument): {
  fileName: string;
  contentBase64: string;
  byteLength: number;
  linkCount: number;
} {
  const lines = buildPacketLines(doc);
  const pages = paginateLines(lines);

  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogObjId = addObject('');
  const pagesObjId = addObject('');
  const fontRegularId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageObjIds: number[] = [];
  let linkCount = 0;

  for (const page of pages) {
    const streamBytes = Buffer.byteLength(page.contentStream, 'utf8');
    const contentObjId = addObject(
      `<< /Length ${streamBytes} >>\nstream\n${page.contentStream}\nendstream`,
    );

    const annotIds: number[] = [];
    for (const link of page.links) {
      linkCount += 1;
      const annotId = addObject(
        `<< /Type /Annot /Subtype /Link /Rect [${link.x1} ${link.y1} ${link.x2} ${link.y2}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfString(link.url)}) >> >>`,
      );
      annotIds.push(annotId);
    }

    const annotsEntry =
      annotIds.length > 0 ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]` : '';

    const pageObjId = addObject(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentObjId} 0 R${annotsEntry} >>`,
    );
    pageObjIds.push(pageObjId);
  }

  objects[catalogObjId - 1] = `<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`;
  objects[pagesObjId - 1] =
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

  const headerChunk = '%PDF-1.4\n';
  const chunks: string[] = [headerChunk];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(headerChunk, 'utf8');

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteOffset);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(entry);
    byteOffset += Buffer.byteLength(entry, 'utf8');
  }

  const xrefOffset = byteOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n`);
  chunks.push('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const pdfBuffer = Buffer.from(chunks.join(''), 'utf8');
  const safeKey = doc.change.jiraIssueKey.replace(/[^A-Za-z0-9_-]/g, '_');

  return {
    fileName: `${safeKey}-packet-v${doc.packet.version}.pdf`,
    contentBase64: pdfBuffer.toString('base64'),
    byteLength: pdfBuffer.byteLength,
    linkCount,
  };
}
