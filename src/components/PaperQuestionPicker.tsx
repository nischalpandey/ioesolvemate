import { CheckCircle2, Loader2, Play, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { IndexedQuestion, SolvedQuestion } from '../types/exam';
import { RichMathText } from './MathBlock';

interface PaperQuestionPickerProps {
  indexedQuestions: IndexedQuestion[];
  solvedQuestions: SolvedQuestion[];
  activeQuestionIdx: number;
  solvingIds: string[];
  isBatchSolving: boolean;
  onOpenSolved: (solvedIdx: number) => void;
  onSolveOne: (question: IndexedQuestion) => void;
  onSolvePaper: (paperLabel: string, questions: IndexedQuestion[]) => void;
  onCancelBatch: () => void;
}

export function PaperQuestionPicker({
  indexedQuestions,
  solvedQuestions,
  activeQuestionIdx,
  solvingIds,
  isBatchSolving,
  onOpenSolved,
  onSolveOne,
  onSolvePaper,
  onCancelBatch,
}: PaperQuestionPickerProps) {
  const papers = useMemo(() => {
    const map = new Map<string, IndexedQuestion[]>();
    for (const q of indexedQuestions) {
      const label = q.paperLabel || 'Question Paper';
      const existing = map.get(label);
      if (existing) {
        existing.push(q);
      } else {
        map.set(label, [q]);
      }
    }
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [indexedQuestions]);

  const [selectedPaperLabel, setSelectedPaperLabel] = useState<string>(
    () => papers[0]?.label || 'Question Paper'
  );

  const activePaper =
    papers.find((p) => p.label === selectedPaperLabel) || papers[0] || null;

  if (!activePaper) return null;

  const solvedMap = new Map<string, number>();
  solvedQuestions.forEach((sq, idx) => {
    if (sq.sourceId) {
      solvedMap.set(sq.sourceId, idx);
    }
  });

  const activePaperUnsolved = activePaper.items.filter((q) => !solvedMap.has(q.id));
  const activePaperSolvedCount = activePaper.items.length - activePaperUnsolved.length;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="text-sm font-semibold text-slate-900">
            Paper &amp; Question Picker
          </div>
          <p className="text-xs text-slate-500">
            {papers.length > 1
              ? `${papers.length} exam papers · ${indexedQuestions.length} questions detected. Click any question to solve it fast.`
              : `${indexedQuestions.length} questions detected. Click any question to solve it fast.`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isBatchSolving ? (
            <button
              type="button"
              onClick={onCancelBatch}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Stop ({solvingIds.length} running)
            </button>
          ) : activePaperUnsolved.length > 0 ? (
            <button
              type="button"
              onClick={() => onSolvePaper(activePaper.label, activePaperUnsolved)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className="w-3 h-3" />
              Solve Remaining ({activePaperUnsolved.length})
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 px-2.5 py-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Paper Solved ({activePaperSolvedCount}/{activePaper.items.length})
            </span>
          )}
        </div>
      </div>

      {/* Paper Year / Set Tabs */}
      {papers.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {papers.map((p) => {
            const pSolved = p.items.filter((q) => solvedMap.has(q.id)).length;
            const isSelected = p.label === activePaper.label;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setSelectedPaperLabel(p.label)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {p.label}{' '}
                <span className={isSelected ? 'text-slate-300 font-mono' : 'text-slate-500 font-mono'}>
                  ({pSolved}/{p.items.length})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Question Cards for Active Paper */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-0.5">
        {activePaper.items.map((q) => {
          const solvedIdx = solvedMap.get(q.id);
          const isSolved = solvedIdx !== undefined;
          const isViewing = isSolved && solvedIdx === activeQuestionIdx;
          const isRunning = solvingIds.includes(q.id);

          return (
            <button
              key={q.id}
              type="button"
              disabled={isRunning}
              onClick={() => {
                if (isSolved) {
                  onOpenSolved(solvedIdx);
                } else {
                  onSolveOne(q);
                }
              }}
              className={`text-left p-2.5 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 ${
                isViewing
                  ? 'border-blue-700 bg-blue-50/70'
                  : isSolved
                    ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                    : isRunning
                      ? 'border-blue-300 bg-blue-50/40 cursor-wait'
                      : 'border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-xs font-semibold text-slate-900 truncate">
                  {q.questionNumber}
                </span>
                <span className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 shrink-0">
                  <span>{q.marks}M</span>
                  {isRunning ? (
                    <Loader2 className="w-3 h-3 animate-spin text-blue-700" />
                  ) : isSolved ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <span className="text-blue-700 font-sans font-medium">Solve</span>
                  )}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 leading-relaxed max-h-14 overflow-hidden">
                <RichMathText text={q.questionStatement} />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
