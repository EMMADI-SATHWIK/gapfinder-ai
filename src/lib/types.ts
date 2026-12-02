export type GapType =
  | 'untested'
  | 'mastered'
  | 'incomplete_recall'
  | 'surface_familiarity'
  | 'conceptual_misconception';

export type CalibrationStatus =
  | 'well_calibrated'
  | 'overconfident_blind_spot'
  | 'underconfident';

export type ProbeType = 'feynman' | 'edge_case' | 'contrast' | 'mechanism';

export interface StudyDocument {
  id: string;
  title: string;
  sourceType: 'pdf' | 'markdown' | 'text' | 'sample';
  wordCount: number;
  pageCount?: number;
  createdAt: string;
}

export interface StudyChunk {
  id: string;
  docId: string;
  docTitle: string;
  chunkIndex: number;
  sectionPath: string;
  pageNumber?: number;
  rawText: string;
  contextualText: string;
  wordCount: number;
  embedding: number[];
  tokens: string[];
}

export interface ConceptNode {
  id: string;
  name: string;
  summary: string;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  keyTerms: string[];
  chunkIds: string[];
  masteryScore: number | null;
  lastConfidence: number | null;
  gapType: GapType;
  calibrationStatus: CalibrationStatus | null;
  attemptCount: number;
}

export interface StudyCorpus {
  id: string;
  title: string;
  subject: string;
  createdAt: string;
  documents: StudyDocument[];
  chunks: StudyChunk[];
  concepts: ConceptNode[];
}

export interface RetrievalHit {
  chunkId: string;
  docTitle: string;
  sectionPath: string;
  pageNumber?: number;
  rawText: string;
  denseScore: number;
  bm25Score: number;
  rrfScore: number;
  mmrRank: number;
  matchedTerms: string[];
  queryOrigin: 'concept' | 'student_answer' | 'both' | 'tutor_query';
}

export interface DiagnosticProbe {
  conceptId: string;
  conceptName: string;
  probeType: ProbeType;
  question: string;
  whyThisMatters: string;
  hint: string;
  targetCriteria: string[];
  retrievedChunks: RetrievalHit[];
}

export interface VerifiedClaim {
  claim: string;
  chunkId: string;
  quote: string;
}

export interface MissingConcept {
  concept: string;
  importance: 'critical' | 'supporting';
  explanation: string;
  chunkId: string;
  quote: string;
}

export interface DetectedMisconception {
  studentStatement: string;
  correction: string;
  chunkId: string;
  quote: string;
}

export interface GapDiagnosis {
  id: string;
  conceptId: string;
  conceptName: string;
  question: string;
  studentAnswer: string;
  confidence: number; // 1 to 5
  masteryScore: number; // 0 to 100
  gapType: Exclude<GapType, 'untested'>;
  calibrationStatus: CalibrationStatus;
  calibrationNote: string;
  summaryFeedback: string;
  verifiedClaims: VerifiedClaim[];
  missingConcepts: MissingConcept[];
  misconceptions: DetectedMisconception[];
  nextDrillFocus: string;
  retrievedChunks: RetrievalHit[];
  createdAt: string;
}
