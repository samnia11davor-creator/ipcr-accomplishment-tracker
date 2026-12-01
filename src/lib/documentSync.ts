import { SHEET2_DOC_TYPES } from '@/data/sheet2MasterData';
import { ActivityStatus, DocumentRecord, DocumentStatus, TaskAttachment } from '@/types';

const DOCUMENT_KEYWORDS = [
  'memo',
  'memorandum',
  'letter',
  'report',
  'pow',
  'fsr',
  'pre-fsr',
  'pir',
  'tor',
  'billing',
  'asa',
  'document',
  'special order',
  'endorsement',
  'transmittal',
  'notice',
  'misc',
];

/**
 * Determines whether a daily activity category / entry represents a document
 * that should automatically be logged to the Document Monitoring (DOC LOG SHEET) ledger.
 */
export function isDocumentCategory(category: string, attachmentsCount = 0): boolean {
  if (attachmentsCount > 0) return true;
  const trimmed = (category || '').trim();
  if (!trimmed) return false;

  if ((SHEET2_DOC_TYPES as readonly string[]).includes(trimmed)) {
    return true;
  }

  const lower = trimmed.toLowerCase();
  return DOCUMENT_KEYWORDS.some((kw) => lower.includes(kw));
}

export function deriveStudyTypeFromCategory(category: string): string {
  const upper = (category || '').trim().toUpperCase();
  if (upper.includes('PRE-FSR') || upper.includes('PRE-FS')) return 'PRE-FS';
  if (upper === 'POW FS' || upper === 'FSR') return 'FS';
  if (upper === 'POW DE' || upper.includes('DETAILED ENGINEERING')) return 'DE';
  if (upper.includes('LARP')) return 'LARP';
  if (upper.includes('SEIA')) return 'SEIA';
  return 'N/A';
}

export function mapActivityStatusToDocumentStatus(status: ActivityStatus): DocumentStatus {
  if (status === 'COMPLETED') return 'Finished';
  if (status === 'ONGOING') return 'On-going';
  return 'Pending';
}

export interface ActivityToDocumentInput {
  activityDate: string;
  description: string;
  output: string;
  category: string;
  project: string;
  imoLocation: string;
  calendarYear: number;
  status: ActivityStatus;
  remarks?: string;
  attachments?: TaskAttachment[];
  docFlowType?: 'Incoming' | 'Outgoing' | 'Internal';
  meansOfTransmission?: string;
  fileDetail?: string;
  sourceActivityId?: string;
}

export function buildDocumentPayloadFromActivity(
  input: ActivityToDocumentInput
): Partial<DocumentRecord> {
  const docStatus = mapActivityStatusToDocumentStatus(input.status);
  const resolvedRef =
    input.fileDetail?.trim() ||
    input.remarks?.trim() ||
    `DOC-${input.calendarYear || 2026}-${Date.now().toString().slice(-4)}`;

  return {
    type: input.docFlowType || 'Incoming',
    documentType: input.category || 'REPORT',
    meansOfTransmission: input.meansOfTransmission || 'DMS / Hand Carried',
    description: input.description.trim(),
    fileDetail: resolvedRef,
    dateReceivedByUser: input.activityDate,
    senderSource: input.imoLocation || 'Regional Office XI',
    project: input.project,
    typeOfStudy: deriveStudyTypeFromCategory(input.category),
    calendarYear: input.calendarYear || 2026,
    dateReceived: input.activityDate,
    actionTaken: input.output.trim() || input.description.trim(),
    dateProcessed: input.status !== 'DRAFT' ? input.activityDate : undefined,
    dateFinished: input.status === 'COMPLETED' ? input.activityDate : undefined,
    status: docStatus,
    remarks: input.remarks?.trim() || undefined,
    attachments: input.attachments || [],
    sourceSheet: 'DAILY_WORK_SYNC',
    sourceActivityId: input.sourceActivityId,
  };
}
