import { Download, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SolvedQuestion } from '../types/exam';
import {
  renderAllQuestionsToPages,
  renderSheetPageToCanvas,
  SHEET_HEIGHT,
  SHEET_WIDTH,
  SheetPage,
} from '../utils/handwrittenSheetRenderer';
import { exportQuestionsToSinglePdf } from '../utils/pdfExport';

interface HandwrittenSheetViewerProps {
  questions: SolvedQuestion[];
  allQuestions?: SolvedQuestion[];
  paperTitle?: string;
  activeQuestionIndex?: number;
}

function SheetCanvasPage({
  page,
  zoom,
  onRegisterCanvas,
}: {
  page: SheetPage;
  zoom: number;
  onRegisterCanvas: (pageNum: number, el: HTMLCanvasElement | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    document.fonts.ready.then(() => {
      if (mounted) setFontsLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    onRegisterCanvas(page.pageNumber, canvas);
    renderSheetPageToCanvas(canvas, page);
    return () => onRegisterCanvas(page.pageNumber, null);
  }, [page, fontsLoaded, onRegisterCanvas]);

  const downloadSinglePage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `exam-sheet-page-${String(page.pageNumber).padStart(2, '0')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="flex flex-col items-center">
      <div className="w-full max-w-[820px] flex items-center justify-between mb-2 px-1">
        <span className="text-xs font-mono text-slate-600 tabular-nums">
          Sheet Page {String(page.pageNumber).padStart(2, '0')} · {page.questionNumber}
          {page.isContinuation ? ' (Contd.)' : ''}
        </span>
        <button
          type="button"
          onClick={downloadSinglePage}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 py-1 px-2 rounded hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download PNG
        </button>
      </div>
      <div
        className="w-full flex justify-center overflow-x-auto pb-2"
      >
        <canvas
          ref={canvasRef}
          style={{
            width: `${Math.round(780 * zoom)}px`,
            height: `${Math.round((780 * zoom * SHEET_HEIGHT) / SHEET_WIDTH)}px`,
          }}
          className="rounded-sm shadow-md border border-slate-300/70 bg-[#fcf9ef] max-w-full h-auto"
        />
      </div>
    </div>
  );
}

export function HandwrittenSheetViewer({
  questions,
  allQuestions,
  paperTitle,
}: HandwrittenSheetViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [activePageIndex, setActivePageIndex] = useState<number | 'all'>('all');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const canvasMapRef = useRef<Map<number, HTMLCanvasElement>>(new Map());

  const pages = useMemo(() => renderAllQuestionsToPages(questions), [questions]);
  const exportTargetQuestions =
    allQuestions && allQuestions.length > 0 ? allQuestions : questions;

  useEffect(() => {
    setActivePageIndex('all');
  }, [questions]);

  const registerCanvas = (pageNum: number, el: HTMLCanvasElement | null) => {
    if (el) canvasMapRef.current.set(pageNum, el);
    else canvasMapRef.current.delete(pageNum);
  };

  const visiblePages =
    activePageIndex === 'all' ? pages : pages.filter((_, idx) => idx === activePageIndex);

  const handleDownloadAllPdf = async () => {
    if (isExportingPdf || exportTargetQuestions.length === 0) return;
    setIsExportingPdf(true);
    try {
      await exportQuestionsToSinglePdf({
        paperTitle: paperTitle || 'IOE-Answer-Sheet',
        questions: exportTargetQuestions,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-2.5 no-print">
        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
            Answer Booklet ({pages.length} {pages.length === 1 ? 'Page' : 'Pages'}):
          </span>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
            <button
              type="button"
              onClick={() => setActivePageIndex('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activePageIndex === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Pages
            </button>
            {pages.map((p, idx) => (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => setActivePageIndex(idx)}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded transition-colors whitespace-nowrap shrink-0 ${
                  activePageIndex === idx
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                P{p.pageNumber}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center border border-slate-200 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}
              className="p-1.5 text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.15).toFixed(2)))}
              className="p-1.5 text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
          {exportTargetQuestions.length > 0 && (
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleDownloadAllPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Building PDF...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  {exportTargetQuestions.length > 1
                    ? `Download All in PDF (${exportTargetQuestions.length} Q)`
                    : 'Download PDF'}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-8 bg-slate-200/60 border border-slate-200 rounded-xl p-4 sm:p-6">
        {visiblePages.map((page) => (
          <SheetCanvasPage
            key={page.pageNumber}
            page={page}
            zoom={zoom}
            onRegisterCanvas={registerCanvas}
          />
        ))}
      </div>
    </div>
  );
}
