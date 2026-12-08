import { DocumentChunk } from '@/types';
import { generateChunkUuid } from './utils';

export interface ChunkerOptions {
  /** Target chunk size in tokens (~4 chars/token). Default: 900 (~3,600 chars). */
  targetTokens?: number;
  /** Overlap ratio between consecutive chunks. Default: 0.15 (15% / ~135 tokens). */
  overlapRatio?: number;
}

export interface ChunkDocumentInput {
  title: string;
  text: string;
  source?: string;
  options?: ChunkerOptions;
}

interface MarkdownSection {
  section: string;
  content: string;
  startOffset: number;
}

const CHARS_PER_TOKEN = 4;
const DEFAULT_TARGET_TOKENS = 900;
const DEFAULT_OVERLAP_RATIO = 0.15;

/**
 * Splits normalized document text into logical sections based on Markdown headings (# through ######),
 * maintaining a hierarchical breadcrumb (e.g., "Architecture > Retrieval") while tracking character offsets.
 */
function extractMarkdownSections(normalizedText: string): MarkdownSection[] {
  const lines = normalizedText.split('\n');
  const sections: MarkdownSection[] = [];
  const headingStack: Array<{ level: number; text: string }> = [];

  let currentLines: string[] = [];
  let currentSection = 'Document Overview';
  let currentStartOffset = 0;
  let runningOffset = 0;
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const lineWithNewlineLength = line.length + (i < lines.length - 1 ? 1 : 0);
    const trimmed = line.trim();

    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeFence = !inCodeFence;
    }

    const headingMatch = !inCodeFence ? /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed) : null;

    if (headingMatch) {
      // Flush accumulated content before starting the new section
      const flushed = currentLines.join('\n').trim();
      if (flushed.length > 0) {
        sections.push({
          section: currentSection,
          content: flushed,
          startOffset: currentStartOffset,
        });
      }

      const level = headingMatch[1]!.length;
      const headingTitle = headingMatch[2]!.trim();

      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text: headingTitle });

      currentSection = headingStack.map((h) => h.text).join(' > ');
      currentLines = [line];
      currentStartOffset = runningOffset;
    } else {
      if (currentLines.length === 0) {
        currentStartOffset = runningOffset;
      }
      currentLines.push(line);
    }

    runningOffset += lineWithNewlineLength;
  }

  const remaining = currentLines.join('\n').trim();
  if (remaining.length > 0) {
    sections.push({
      section: currentSection,
      content: remaining,
      startOffset: currentStartOffset,
    });
  }

  return sections;
}

/**
 * Splits text into sentences without breaking common abbreviations or decimal numbers.
 */
function splitSentences(text: string): string[] {
  const rawParts = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\[])/);
  const merged: string[] = [];

  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const prev = merged[merged.length - 1];
    if (prev && /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs|etc|e\.g|i\.e|Fig|Sec|No)\.$/i.test(prev)) {
      merged[merged.length - 1] = `${prev} ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  }

  return merged.length > 0 ? merged : [text.trim()];
}

/**
 * Hard character-level fallback splitter that prefers word boundaries before slicing mid-word.
 */
function splitByCharacters(text: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let end = Math.min(cursor + maxChars, text.length);
    if (end < text.length) {
      const lastSpace = text.lastIndexOf(' ', end);
      if (lastSpace > cursor + Math.floor(maxChars * 0.5)) {
        end = lastSpace;
      }
    }
    const slice = text.slice(cursor, end).trim();
    if (slice.length > 0) {
      pieces.push(slice);
    }
    cursor = end;
    while (cursor < text.length && text[cursor] === ' ') {
      cursor++;
    }
  }

  return pieces;
}

/**
 * Recursively breaks an oversized text block down using the hierarchy:
 * Paragraphs -> Sentences -> Character-level fallback.
 */
function recursiveSplitBlock(block: string, maxChars: number): string[] {
  const trimmed = block.trim();
  if (trimmed.length <= maxChars) {
    return trimmed ? [trimmed] : [];
  }

  // Level 2: Paragraph boundaries (\n\n+)
  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length > 1) {
    const result: string[] = [];
    for (const para of paragraphs) {
      if (para.length <= maxChars) {
        result.push(para);
      } else {
        result.push(...recursiveSplitBlock(para, maxChars));
      }
    }
    return result;
  }

  // Level 3: Sentence boundaries
  const sentences = splitSentences(trimmed);
  if (sentences.length > 1) {
    const result: string[] = [];
    for (const sentence of sentences) {
      if (sentence.length <= maxChars) {
        result.push(sentence);
      } else {
        result.push(...splitByCharacters(sentence, maxChars));
      }
    }
    return result;
  }

  // Level 4: Character-level last resort
  return splitByCharacters(trimmed, maxChars);
}

/**
 * Selects trailing atomic units from a completed chunk to create ~15% overlap for the next chunk.
 */
function buildOverlapUnits(units: string[], maxOverlapChars: number): string[] {
  if (maxOverlapChars <= 0 || units.length === 0) return [];

  const overlap: string[] = [];
  let charCount = 0;

  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i]!;
    const separatorCost = overlap.length > 0 ? 2 : 0;
    if (charCount + unit.length + separatorCost > maxOverlapChars && overlap.length > 0) {
      break;
    }
    if (unit.length > maxOverlapChars && overlap.length === 0) {
      // Take tail slice of an oversized unit at a clean word boundary
      const tail = unit.slice(-maxOverlapChars);
      const firstSpace = tail.indexOf(' ');
      const cleanTail = firstSpace > 0 ? tail.slice(firstSpace + 1).trim() : tail.trim();
      if (cleanTail) overlap.unshift(cleanTail);
      break;
    }
    overlap.unshift(unit);
    charCount += unit.length + separatorCost;
  }

  return overlap;
}

/**
 * Splits a Markdown or plain-text document into structure-aware chunks with deterministic metadata.
 */
export function chunkDocument({
  title,
  text,
  source = 'pasted-document.txt',
  options,
}: ChunkDocumentInput): DocumentChunk[] {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new Error('Document title is required for chunking.');
  }

  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    throw new Error('Document text cannot be empty.');
  }

  const targetTokens = options?.targetTokens ?? DEFAULT_TARGET_TOKENS;
  const overlapRatio = options?.overlapRatio ?? DEFAULT_OVERLAP_RATIO;
  const maxChunkChars = Math.max(200, Math.round(targetTokens * CHARS_PER_TOKEN));
  const overlapChars = Math.round(maxChunkChars * overlapRatio);

  // Level 1: Markdown heading & section boundaries
  const sections = extractMarkdownSections(normalized);

  interface DraftChunk {
    text: string;
    section: string;
    position: number;
  }

  const drafts: DraftChunk[] = [];

  for (const sec of sections) {
    const atomicUnits = recursiveSplitBlock(sec.content, maxChunkChars);
    if (atomicUnits.length === 0) continue;

    let currentUnits: string[] = [];
    let currentLength = 0;
    let chunkOffset = sec.startOffset;
    let consumedInSection = 0;

    for (const unit of atomicUnits) {
      const separatorLen = currentUnits.length > 0 ? 2 : 0;

      if (currentUnits.length > 0 && currentLength + separatorLen + unit.length > maxChunkChars) {
        const chunkText = currentUnits.join('\n\n').trim();
        drafts.push({
          text: chunkText,
          section: sec.section,
          position: chunkOffset,
        });

        const overlapUnits = buildOverlapUnits(currentUnits, overlapChars);
        const overlapText = overlapUnits.join('\n\n');
        chunkOffset = sec.startOffset + Math.max(0, consumedInSection - overlapText.length);

        currentUnits = [...overlapUnits];
        currentLength = overlapText.length;
      }

      const sep = currentUnits.length > 0 ? 2 : 0;
      currentUnits.push(unit);
      currentLength += sep + unit.length;
      consumedInSection += unit.length + 2;
    }

    if (currentUnits.length > 0) {
      const finalText = currentUnits.join('\n\n').trim();
      // Merge tiny trailing remainder into previous chunk of the same section if within 115% budget
      const prevDraft = drafts[drafts.length - 1];
      if (
        prevDraft &&
        prevDraft.section === sec.section &&
        finalText.length < Math.floor(maxChunkChars * 0.2) &&
        prevDraft.text.length + 2 + finalText.length <= Math.floor(maxChunkChars * 1.15)
      ) {
        prevDraft.text = `${prevDraft.text}\n\n${finalText}`;
      } else {
        drafts.push({
          text: finalText,
          section: sec.section,
          position: chunkOffset,
        });
      }
    }
  }

  const totalChunks = drafts.length;
  const cleanSource = source.trim() || 'pasted-document.txt';

  return drafts.map((draft, chunkIndex) => ({
    id: generateChunkUuid(cleanTitle, chunkIndex),
    text: draft.text,
    metadata: {
      title: cleanTitle,
      source: cleanSource,
      section: draft.section,
      chunkIndex,
      totalChunks,
      position: draft.position,
    },
  }));
}