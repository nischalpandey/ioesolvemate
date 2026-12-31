import { ArrowLeft, Download, FileImage, Loader2, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EngineeringDiagram, ExamPaperSolution, OutputMode } from '../types/exam';
import {
  exportQuestionsToSinglePdf,
  sortQuestionsInPaperOrder,
} from '../utils/pdfExport';
import { CleanAcademicView } from './CleanAcademicView';
import { EngineeringDiagramSVG } from './EngineeringDiagramSVG';
import { HandwrittenSheetViewer } from './HandwrittenSheetViewer';
import { RichMathText } from './MathBlock';

export type AnswerSheetTab = OutputMode | 'diagrams';

interface AnswerSheetPanelProps {
  paper: ExamPaperSolution;
  activeQuestionIdx: number;
  onSelectQuestionIdx: (idx: number) => void;
  activeTab: AnswerSheetTab;
  onSelectTab: (tab: AnswerSheetTab) => void;
  onBack?: () => void;
  backLabel?: string;
}

function collectDiagrams(
  questions: ExamPaperSolution['questions']
): Array<{ label: string; diagram: EngineeringDiagram }> {
  return questions.flatMap((q) => [
    ...(q.diagrams || []).map((d) => ({
      label: `${q.questionNumber} · Overview`,
      diagram: d,
    })),
    ...(q.solutionSteps || [])
      .map((s, idx) =>
        s.diagram
          ? {
              label: `${q.questionNumber} · Step ${idx + 1}`,
              diagram: s.diagram,
            }
          : null
      )
      .filter((x): x is { label: string; diagram: EngineeringDiagram } => x !== null),
  ]);
}

export function AnswerSheetPanel({
  paper,
  activeQuestionIdx,
  onSelectQuestionIdx,
  activeTab,
  onSelectTab,
  onBack,
  backLabel = 'Back to Saved Scripts',
}: AnswerSheetPanelProps) {
  const orderedQuestions = useMemo(
    () => sortQuestionsInPaperOrder(paper.questions, paper.indexedQuestions),
    [paper.questions, paper.indexedQuestions]
  );

  const activeQuestion = orderedQuestions[activeQuestionIdx] || orderedQuestions[0] || null;
  const targetQuestions = activeQuestion ? [activeQuestion] : orderedQuestions;
  const diagrams = collectDiagrams(targetQuestions);

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);

  const totalMarks =
    paper.requestedMarks === 'auto'
      ? orderedQuestions.reduce((acc, q) => acc + (q.marks || 0), 0)
      : paper.requestedMarks;

  const handleDownloadAllPdf = async () => {
    if (isExportingPdf || orderedQuestions.length === 0) return;
    setIsExportingPdf(true);
    setPdfProgress({ done: 0, total: orderedQuestions.length });
    try {
      await exportQuestionsToSinglePdf({
        paperTitle: paper.paperTitle,
        questions: orderedQuestions,
        indexedQuestions: paper.indexedQuestions,
        onProgress: (done, total) => setPdfProgress({ done, total }),
      });
    } finally {
      setIsExportingPdf(false);
      setPdfProgress(null);
    }
  };

  return (
    <div className="space-y-5">
      {onBack && (
        <div className="no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {backLabel}
          </button>
        </div>
      )}

      {/* Answer Sheet Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
            <RichMathText text={paper.paperTitle} />
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{paper.detectedBranch}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {orderedQuestions.length}{' '}
              {orderedQuestions.length === 1 ? 'Question' : 'Questions'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {paper.requestedMarks === 'auto'
                ? `Auto · ${totalMarks} Marks`
                : `${totalMarks} Marks Target`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Answer sheet view"
            className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mode_a'}
              onClick={() => onSelectTab('mode_a')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'mode_a'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Handwritten
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mode_b'}
              onClick={() => onSelectTab('mode_b')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'mode_b'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Academic
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mode_c'}
              onClick={() => onSelectTab('mode_c')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'mode_c'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Both
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diagrams'}
              onClick={() => onSelectTab('diagrams')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'diagrams'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Diagrams ({diagrams.length})
            </button>
          </div>

          <button
            type="button"
            disabled={isExportingPdf || orderedQuestions.length === 0}
            onClick={() => void handleDownloadAllPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isExportingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {pdfProgress && pdfProgress.total > 0
                  ? `PDF (${pdfProgress.done}/${pdfProgress.total})`
                  : 'Building PDF...'}
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                {orderedQuestions.length > 1
                  ? `Download All in PDF (${orderedQuestions.length} Q)`
                  : 'Download PDF'}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Multi-question selector tabs when > 1 question */}
      {orderedQuestions.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-print">
          {orderedQuestions.map((q, idx) => (
            <button
              key={`${q.questionNumber}-${idx}`}
              type="button"
              onClick={() => onSelectQuestionIdx(idx)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                activeQuestionIdx === idx
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {q.questionNumber} · {q.marks}M
            </button>
          ))}
        </div>
      )}

      {/* Tab Content */}
      {activeTab === 'mode_a' && (
        <HandwrittenSheetViewer
          questions={
            orderedQuestions.length > 1 && activeQuestion ? [activeQuestion] : orderedQuestions
          }
          allQuestions={orderedQuestions}
          paperTitle={paper.paperTitle}
        />
      )}

      {activeTab === 'mode_b' && activeQuestion && <CleanAcademicView question={activeQuestion} />}

      {activeTab === 'mode_c' && activeQuestion && (
        <div className="space-y-8">
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 no-print">
              <h3 className="text-sm font-semibold text-slate-800">
                Handwritten IOE Answer Sheet
              </h3>
              <span className="text-xs text-slate-500">
                Black pen handwriting · Ruled TU/IOE copy & pencil figures
              </span>
            </div>
            <HandwrittenSheetViewer
              questions={[activeQuestion]}
              allQuestions={orderedQuestions}
              paperTitle={paper.paperTitle}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 no-print">
              <h3 className="text-sm font-semibold text-slate-800">Clean Academic Solution</h3>
              <span className="text-xs text-slate-500">
                Typeset KaTeX derivations & vector schematics
              </span>
            </div>
            <CleanAcademicView question={activeQuestion} />
          </div>
        </div>
      )}

      {activeTab === 'diagrams' && (
        <div className="space-y-4">
          {diagrams.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <FileImage className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-800">
                No diagrams for this question
              </p>
              <p className="text-xs text-slate-500">
                This question is purely textual or numerical without overview or step-by-step figures.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {diagrams.map((item, idx) => (
                <div key={`${item.label}-${idx}`} className="space-y-2">
                  <div className="text-xs font-mono text-slate-500">{item.label}</div>
                  <EngineeringDiagramSVG diagram={item.diagram} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
