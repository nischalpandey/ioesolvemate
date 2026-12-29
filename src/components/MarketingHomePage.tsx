import { ArrowRight, BookOpen, ChevronDown, FileText, PenTool } from 'lucide-react';
import { useState } from 'react';

interface MarketingHomePageProps {
  onStartSolving: () => void;
  onOpenGuide: () => void;
}

const HERO_IMAGE = '/src/assets/images/hero_exam_desk_1798516048348.jpg';
const UPLOAD_IMAGE = '/src/assets/images/feature_multimodal_upload_1798516049545.jpg';
const DIAGRAM_IMAGE = '/src/assets/images/feature_pencil_diagrams_1798516049963.jpg';

const SUPPORTED_BRANCHES = [
  { code: 'BCE', name: 'Civil Engineering', topics: 'Structural analysis, FBD, SFD/BMD, surveying, geotech' },
  { code: 'BEL', name: 'Electrical Engineering', topics: 'Circuit theorems, machines, power systems, measurements' },
  { code: 'BEX / BEI', name: 'Electronics & Communication', topics: 'Analog/digital circuits, op-amps, signals, logic gates' },
  { code: 'BCT', name: 'Computer Engineering', topics: 'Algorithms, networks, operating systems, DBMS, architectures' },
  { code: 'BME', name: 'Mechanical Engineering', topics: 'Thermodynamics, fluid mechanics, machine design, mechanics' },
  { code: 'BAM', name: 'Automobile & Allied', topics: 'IC engines, chassis dynamics, control systems, mechatronics' },
];

const DIAGRAM_CATEGORIES = [
  'Electrical & Electronic Circuits',
  'Op-Amps & Logic Gate Networks',
  'Free-Body Diagrams (FBD)',
  'Shear Force & Bending Moment (SFD / BMD)',
  'Thermodynamic Cycles (P-V, T-S)',
  'Control Block Diagrams & Flowcharts',
  'Stress-Strain & Characteristic Curves',
  'Step-by-Step Circuit Reductions',
];

const FAQ_ITEMS = [
  {
    q: 'What is IOE SolveMate?',
    a: 'IOE SolveMate is an engineering examination solver tailored to the Institute of Engineering (IOE), Tribhuvan University, Nepal. It produces step-by-step solutions formatted as black-pen handwritten ruled answer sheets alongside clean academic KaTeX solutions and labelled pencil diagrams.',
  },
  {
    q: 'Which file formats can I upload to IOE SolveMate?',
    a: 'You can type questions directly or upload up to 6 files in PNG, JPG, WebP, PDF, or Microsoft Word (.docx) format. Embedded circuit diagrams and figures inside .docx files are extracted automatically.',
  },
  {
    q: 'Does IOE SolveMate support both the 60-mark new syllabus and 80-mark old syllabus?',
    a: 'Yes. The marks detector supports all common IOE weightages (2, 4, 5, 6, 8, 10, 12, and 16 marks), and the Marking Guide includes dedicated time-management strategies for both the 3-hour 60-mark new syllabus and the 3-hour 80-mark old syllabus.',
  },
  {
    q: 'Which engineering branches are covered?',
    a: 'IOE SolveMate supports Civil (BCE), Electrical (BEL), Electronics and Communication (BEX/BEI), Computer (BCT), Mechanical (BME), Automobile (BAM), Chemical, Control and Instrumentation, and Mechatronics engineering.',
  },
  {
    q: 'How are answers formatted to score full marks in IOE exams?',
    a: 'Answers omit filler headings like "To Find" or "Relevant Theory:" and start directly with relevant theory after concise Given values in SI units. Governing formulas and final answers are boxed, equation transitions use real ⇒ implies symbols, and key steps include neat, non-overlapping labelled pencil diagrams.',
  },
];

export function MarketingHomePage({
  onStartSolving,
  onOpenGuide,
}: MarketingHomePageProps) {
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);

  return (
    <div className="bg-white text-slate-900">
      {/* Hero Section */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 lg:pt-20 pb-12 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Copy Column */}
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-xs sm:text-sm font-medium text-slate-500">
              Institute of Engineering · Tribhuvan University · Nepal
            </p>

            <div className="space-y-3">
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-slate-900 leading-[1.08] text-balance">
                IOE SolveMate
              </h1>
              <p className="font-display text-xl sm:text-2xl font-medium text-blue-700 tracking-tight text-balance">
                Prepare smarter. Write like a topper.
              </p>
            </div>

            <p className="text-base sm:text-[17px] text-slate-600 leading-relaxed max-w-xl">
              Upload a question photo, scanned PDF, or Word (.docx) paper and receive a step-by-step TU/IOE answer written in neat black pen on ruled exam paper—complete with SI units, real ⇒ derivations, and non-overlapping pencil diagrams.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={onStartSolving}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Start Solving Free
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenGuide}
                className="px-2 py-2.5 text-sm font-medium text-slate-700 hover:text-blue-700 underline underline-offset-4 decoration-slate-300 hover:decoration-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Read IOE Marking Guide
              </button>
            </div>
          </div>

          {/* Right Editorial Hero Visual */}
          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[280px] sm:min-h-[360px] lg:min-h-full relative">
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 bg-gradient-to-br from-slate-100 to-slate-200">
                <PenTool className="w-8 h-8 mb-2" />
                <span className="text-xs font-medium">Handwritten IOE Answer Sheet</span>
              </div>
              <img
                src={HERO_IMAGE}
                alt="Sunlit engineering study desk with an open ruled answer sheet filled with black-ink derivations, pencil circuit diagrams, drafting ruler, and scientific calculator"
                referrerPolicy="no-referrer"
                className="relative w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 mt-14 pt-8 border-t border-slate-200">
          {[
            { value: 'Photo · PDF · DOCX', label: 'Direct multi-format paper upload' },
            { value: '60M & 80M', label: 'New and old IOE syllabus pacing' },
            { value: '2M to 16M', label: 'Auto-detected marks calibration' },
            { value: 'Handwritten Default', label: 'Black pen & pencil figures' },
          ].map((item) => (
            <div key={item.label} className="space-y-1">
              <p className="font-display text-lg sm:text-xl font-semibold text-slate-900 tabular-nums">
                {item.value}
              </p>
              <p className="text-xs sm:text-sm text-slate-500">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Capabilities — Asymmetric Bento Section */}
      <section
        id="capabilities"
        className="bg-slate-50 border-y border-slate-200 py-16 sm:py-20"
      >
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              Built around how TU/IOE examiners actually award marks
            </h2>
            <p className="text-base text-slate-600 leading-relaxed">
              Every answer follows the clean, scannable layout of a distinction-grade engineering copy—without filler headings or cramped sketches.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Wide Card 01 */}
            <article className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-6 p-6 sm:p-8 flex flex-col justify-between space-y-5">
                <div className="space-y-3">
                  <p className="text-xs font-mono text-slate-500 tabular-nums">01</p>
                  <h3 className="font-display text-xl font-semibold text-slate-900">
                    Handwritten Black-Pen Answer Sheets
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Answers render directly on ruled off-white TU/IOE examination paper in crisp black ballpoint ink. Minimal <span className="font-mono text-slate-800">Given:</span> data leads straight into relevant theory, boxed formulas, step-by-step substitutions with real <span className="font-mono text-slate-800">⇒</span> arrows, and double-underlined final results with SI units.
                  </p>
                </div>
                <p className="text-xs text-slate-500 pt-3 border-t border-slate-100">
                  Switch anytime between Handwritten Mode, Clean KaTeX Academic View, or Both.
                </p>
              </div>
              <div className="md:col-span-6 relative min-h-[240px] bg-slate-100">
                <div className="absolute inset-0 flex items-center justify-center text-slate-400">
                  <PenTool className="w-7 h-7" />
                </div>
                <img
                  src={DIAGRAM_IMAGE}
                  alt="Macro photograph of a mechanical pencil and drafting triangle next to neat hand-drawn electrical circuit and bending moment diagrams on ruled paper"
                  referrerPolicy="no-referrer"
                  className="relative w-full h-full object-cover"
                />
              </div>
            </article>

            {/* Narrow Card 02 */}
            <article className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] relative bg-slate-100 shrink-0">
                <div className="absolute inset-0 flex items-center justify-center text-slate-400">
                  <FileText className="w-7 h-7" />
                </div>
                <img
                  src={UPLOAD_IMAGE}
                  alt="Printed university engineering exam sheet next to a laptop and smartphone photographing a circuit schematic"
                  referrerPolicy="no-referrer"
                  className="relative w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <p className="text-xs font-mono text-slate-500 tabular-nums">02</p>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    Photo, PDF & Word (.docx) Input
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Type problems directly or upload up to 6 PNG, JPG, WebP, PDF, or Word question papers—including embedded diagrams inside .docx files.
                  </p>
                </div>
              </div>
            </article>

            {/* Narrow Card 03 */}
            <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <p className="text-xs font-mono text-slate-500 tabular-nums">03</p>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Auto-Detect IOE Marks Weightage
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Detects tags like <span className="font-mono text-slate-800">[4]</span>,{' '}
                  <span className="font-mono text-slate-800">(4)</span>,{' '}
                  <span className="font-mono text-slate-800">[4+6]</span>, or{' '}
                  <span className="font-mono text-slate-800">8 marks</span> automatically from text and scans, calibrating answer depth and marking breakdowns cleanly from 2M to 16M.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 text-xs font-mono text-slate-500 tabular-nums">
                2M · 4M · 5M · 6M · 8M · 10M · 12M · 16M
              </div>
            </article>

            {/* Wide Card 04 */}
            <article className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-mono text-slate-500 tabular-nums">04</p>
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  Step-by-Step, Zero-Overlap Engineering Diagrams
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                  Whenever a step benefits from a visual, IOE SolveMate drafts a clean graphite pencil figure inline—using automatic label spacing so values, polarities, and force arrows never collide.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 pt-3 border-t border-slate-100">
                {DIAGRAM_CATEGORIES.map((category) => (
                  <p key={category} className="text-sm text-slate-700 py-0.5">
                    {category}
                  </p>
                ))}
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-10">
        <div className="max-w-xl space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Three steps from question paper to exam-ready copy
          </h2>
          <p className="text-base text-slate-600">
            Keep everything focused: enter a problem, let the solver verify calculations in SI units, and hear a soft chime when your pages are ready.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-2">
          {[
            {
              step: '01.',
              title: 'Add your question or file',
              text: 'Paste typed problems or upload photos, circuit sketches, scanned PDFs, or Word (.docx) question papers.',
            },
            {
              step: '02.',
              title: 'Auto-detect marks and solve',
              text: 'IOE marks weightage is read automatically (or chosen from 2M to 16M). You can cancel anytime while solving.',
            },
            {
              step: '03.',
              title: 'Review, print, or save PNGs',
              text: 'Study directly on the black-pen handwritten pages, switch to KaTeX academic view, print to PDF, or revisit Saved Scripts offline.',
            },
          ].map((item) => (
            <div key={item.step} className="pt-5 border-t border-slate-200 space-y-2.5">
              <p className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                {item.step}
              </p>
              <h3 className="font-display text-lg font-semibold text-slate-900">{item.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Supported Branches + New vs Old Syllabus Reference */}
      <section className="bg-slate-50 border-y border-slate-200 py-16 sm:py-20">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Branches Directory */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Built for every IOE engineering branch
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                Discipline-aware formulas, conventions, and diagram symbols across Tribhuvan University B.E. programs.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
              {SUPPORTED_BRANCHES.map((b) => (
                <div
                  key={b.code}
                  className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 items-baseline"
                >
                  <span className="sm:col-span-2 font-mono text-xs font-semibold text-blue-700 tabular-nums">
                    {b.code}
                  </span>
                  <span className="sm:col-span-4 text-sm font-semibold text-slate-900">
                    {b.name}
                  </span>
                  <span className="sm:col-span-6 text-sm text-slate-600">{b.topics}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Syllabus Pacing Summary */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                New & old syllabus ready
              </h2>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
                <p className="text-sm font-semibold text-slate-900">
                  New Syllabus · 3 Hours · 60 Marks
                </p>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Budget ~2.5–2.7 minutes per mark with 15 minutes reserved to verify SI units, signs, and labelled pencil figures.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
                <p className="text-sm font-semibold text-slate-900">
                  Old Syllabus · 3 Hours · 80 Marks
                </p>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Budget ~1.8–2.0 minutes per mark and favor concise, boxed-formula workings so late long questions are never rushed.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenGuide}
              className="self-start inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              Open complete How to Get Full Marks Guide
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* FAQ Section (matches Schema.org FAQPage JSON-LD for SEO/GSEO) */}
      <section
        id="faq"
        className="max-w-[900px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-8"
      >
        <div className="space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Frequently asked questions
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Clear answers on file formats, IOE syllabus support, and how handwritten copies are structured.
          </p>
        </div>

        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? -1 : idx)}
                  aria-expanded={isOpen}
                  className="w-full py-4 sm:py-5 flex items-center justify-between gap-4 text-left text-base font-semibold text-slate-900 hover:text-blue-700 transition-colors"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-slate-500 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-blue-700' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="pb-5 pr-8 text-sm sm:text-[15px] text-slate-600 leading-relaxed">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Final CTA Band */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 sm:pb-20">
        <div className="bg-slate-900 text-white rounded-2xl px-6 sm:px-12 py-12 sm:py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
              Prepare smarter. Write like a topper.
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Open the solver studio and turn your next IOE question paper into a clean, step-marked handwritten answer sheet.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartSolving}
            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-900 bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Start Solving Now
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
