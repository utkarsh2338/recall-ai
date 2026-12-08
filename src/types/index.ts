export interface DocumentChunkMetadata {
  title: string;
  source: string;
  section: string;
  chunkIndex: number;
  totalChunks: number;
  position: number;
}

export interface DocumentChunk {
  id: string;
  text: string;
  metadata: DocumentChunkMetadata;
}

export interface RetrievedChunk {
  id: string;
  text: string;
  vectorScore: number;
  vector?: number[];
  metadata: DocumentChunkMetadata;
}

export interface RerankedChunk extends RetrievedChunk {
  rerankScore: number;
}

export interface Citation {
  number: number;
  chunkId: string;
  title: string;
  source: string;
  section: string;
  chunkIndex: number;
  totalChunks: number;
  vectorScore: number;
  rerankScore: number;
  text: string;
}

export interface RagMetrics {
  totalMs: number;
  retrievalMs: number;
  rerankMs: number;
  llmMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
}

export interface RagResponse {
  answer: string;
  citations: Citation[];
  noAnswer: boolean;
  metrics: RagMetrics;
}

export interface IngestRequest {
  title: string;
  text: string;
  source?: string;
}

export interface IngestResponse {
  success: boolean;
  indexedChunks: number;
  elapsedMs: number;
  title: string;
  source: string;
}

export interface IndexedDocumentRecord {
  title: string;
  source: string;
  indexedChunks: number;
  elapsedMs: number;
  indexedAt: string;
  isUpdate: boolean;
}