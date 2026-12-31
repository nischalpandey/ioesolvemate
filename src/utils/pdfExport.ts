import { jsPDF } from 'jspdf';
import { IndexedQuestion, SolvedQuestion } from '../types/exam';
import {
  renderAllQuestionsToPages,
  renderSheetPageToCanvas,
  SHEET_HEIGHT,
  SHEET_WIDTH,
} from './handwrittenSheetRenderer';

export function sortQuestionsInPaperOrder(
  questions: SolvedQuestion[],
  indexedQuestions?: IndexedQuestion[]
): SolvedQuestion[] {
  if (!indexedQuestions || indexedQuestions.length === 0) {
    return questions;
  }
  const orderMap = new Map<string, number>();
  indexedQuestions.forEach((iq, idx) => {
    orderMap.set(iq.id, idx);
  });

  return [...questions].sort((a, b) => {
    const aIdx = a.sourceId ? orderMap.get(a.sourceId) : undefined;
    const bIdx = b.sourceId ? orderMap.get(b.sourceId) : undefined;
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return 0;
  });
}

function sanitizePdfFilename(paperTitle: string): string {
  const slug = (paperTitle || 'IOE-Answer-Sheet')
    .replace(/[^a-zA-Z0-9\s-_]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
  return `${slug || 'IOE-Answer-Sheet'}-IOE-SolveMate.pdf`;
}

export async function exportQuestionsToSinglePdf(options: {
  paperTitle: string;
  questions: SolvedQuestion[];
  indexedQuestions?: IndexedQuestion[];
  onProgress?: (completedPages: number, totalPages: number) => void;
}): Promise<void> {
  const { paperTitle, questions, indexedQuestions, onProgress } = options;
  if (!questions || questions.length === 0) {
    throw new Error('No solved questions available to export.');
  }

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const orderedQuestions = sortQuestionsInPaperOrder(questions, indexedQuestions);
  const pages = renderAllQuestionsToPages(orderedQuestions);
  if (pages.length === 0) {
    throw new Error('No pages could be rendered for PDF export.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const canvas = document.createElement('canvas');
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;

  onProgress?.(0, pages.length);

  for (let i = 0; i < pages.length; i++) {
    renderSheetPageToCanvas(canvas, pages[i]);
    if (i > 0) {
      doc.addPage('a4', 'portrait');
    }
    const imgData = canvas.toDataURL('image/jpeg', 0.9);
    doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    onProgress?.(i + 1, pages.length);

    // Yield occasionally so the browser keeps the progress UI responsive on large multi-question PDFs
    if (i % 3 === 2 && i + 1 < pages.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  doc.save(sanitizePdfFilename(paperTitle));
}
