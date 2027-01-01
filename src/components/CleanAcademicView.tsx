import { CheckCircle2 } from 'lucide-react';
import { SolvedQuestion } from '../types/exam';
import { EngineeringDiagramSVG } from './EngineeringDiagramSVG';
import { MathBlock, RichMathText } from './MathBlock';

interface CleanAcademicViewProps {
  question: SolvedQuestion;
}

export function CleanAcademicView({ question }: CleanAcademicViewProps) {
  return (
    <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-7">
      {/* Header & Question Statement */}
      <header className="space-y-3 pb-5 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono font-semibold text-blue-700">{question.questionNumber}</span>
          <span aria-hidden="true">·</span>
          <span>{question.branch}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{question.marks} Marks</span>
          <span aria-hidden="true">·</span>
          <span className="capitalize">{question.questionType.replace('_', ' ')}</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-snug">
          <RichMathText text={question.questionStatement} />
        </h2>
      </header>

      {/* Given Data (compact table, no "To Find") */}
      {question.givenData.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 tracking-tight">Given:</h3>
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-2 px-3 font-medium">Quantity</th>
                  <th className="py-2 px-3 font-medium">Symbol</th>
                  <th className="py-2 px-3 font-medium text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {question.givenData.map((g, i) => (
                  <tr key={i} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3 text-slate-700">
                      <RichMathText text={g.description} />
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-900">
                      <RichMathText text={g.symbol} />
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900">
                      <RichMathText text={g.value} />{' '}
                      {g.unit && (
                        <span className="text-slate-500">
                          <RichMathText text={g.unit} />
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Direct Relevant Theory paragraph (no redundant heading) */}
      {question.relevantTheory && (
        <section>
          <p className="text-[15px] leading-relaxed text-slate-700 max-w-4xl">
            <RichMathText text={question.relevantTheory} />
          </p>
        </section>
      )}

      {/* Direct Required Formulas (no redundant heading) */}
      {question.requiredFormulas.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {question.requiredFormulas.map((f, idx) => (
            <div key={idx} className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-2">
              <div className="text-xs font-medium text-slate-600">
                <RichMathText text={f.name} />
              </div>
              <div className="bg-white border border-slate-200 rounded-md px-3 py-2 text-slate-900">
                <MathBlock latex={f.latex || f.handwrittenText} displayMode={true} />
              </div>
              {f.variablesNote && (
                <p className="text-xs text-slate-500 leading-relaxed">
                  <RichMathText text={f.variablesNote} />
                </p>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Direct Overview Engineering Diagrams (no redundant heading) */}
      {question.diagrams.length > 0 && (
        <section className="grid grid-cols-1 gap-5">
          {question.diagrams.map((diag, idx) => (
            <EngineeringDiagramSVG key={idx} diagram={diag} />
          ))}
        </section>
      )}

      {/* Direct Step-by-Step Solution (no redundant heading) */}
      {question.solutionSteps.length > 0 && (
        <section className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {question.solutionSteps.map((step, idx) => (
            <div key={idx} className="p-4 sm:p-5 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  Step {idx + 1}: <RichMathText text={step.stepTitle} />
                </h4>
                {step.intermediateResult && (
                  <span className="text-xs font-mono text-blue-700 tabular-nums max-w-full">
                    ⇒ <RichMathText text={step.intermediateResult} />
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                <RichMathText text={step.explanation} />
              </p>
              {(step.latexEquation || step.handwrittenEquation) && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-md px-4 py-2.5 text-slate-900">
                  <MathBlock latex={step.latexEquation || step.handwrittenEquation || ''} displayMode={true} />
                </div>
              )}
              {step.diagram && (
                <div className="pt-2">
                  <EngineeringDiagramSVG diagram={step.diagram} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Tables */}
      {question.tables.length > 0 && (
        <section className="space-y-4">
          {question.tables.map((tbl, idx) => (
            <div key={idx} className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                <RichMathText text={tbl.title} />
              </h4>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      {tbl.headers.map((h, hIdx) => (
                        <th key={hIdx} className="py-2.5 px-3 font-medium whitespace-nowrap">
                          <RichMathText text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tbl.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="py-2 px-3 font-mono tabular-nums text-slate-700">
                            <RichMathText text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Direct Boxed Final Answer */}
      <section className="border border-blue-200 bg-blue-50/40 rounded-lg p-5 space-y-3">
        {(question.finalAnswer.latexResult || question.finalAnswer.handwrittenResult) && (
          <div className="bg-white border border-blue-200 rounded-md px-4 py-3 text-slate-900 flex items-center gap-3">
            <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
            <div className="flex-1 min-w-0">
              <MathBlock
                latex={question.finalAnswer.latexResult || question.finalAnswer.handwrittenResult}
                displayMode={true}
              />
            </div>
          </div>
        )}
        <p className="text-sm text-slate-800 leading-relaxed">
          <RichMathText text={question.finalAnswer.summaryText} />
        </p>
        {question.finalAnswer.verificationNote && (
          <p className="text-xs text-slate-600 font-mono">
            <RichMathText text={question.finalAnswer.verificationNote} />
          </p>
        )}
      </section>

      {/* Direct Conclusion & IOE Marking Scheme */}
      <footer className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
        <div>
          <p className="text-sm text-slate-700 leading-relaxed">
            <RichMathText text={question.conclusion} />
          </p>
        </div>

        {question.examinerMarkingScheme.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
              IOE Nepal (TU) Marking Scheme
            </h4>
            <ul className="space-y-1 text-xs text-slate-600">
              {question.examinerMarkingScheme.map((m, idx) => (
                <li key={idx} className="font-mono tabular-nums">
                  • <RichMathText text={m} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </footer>
    </article>
  );
}
