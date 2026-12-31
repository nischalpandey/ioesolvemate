export type EngineeringBranch =
  | 'Auto-Detect'
  | 'Electrical Engineering'
  | 'Electronics & Communication'
  | 'Mechanical Engineering'
  | 'Civil Engineering'
  | 'Computer Engineering'
  | 'Chemical Engineering'
  | 'Automobile Engineering'
  | 'Control & Instrumentation'
  | 'Mechatronics';

export type MarksValue = 'auto' | 2 | 4 | 5 | 6 | 8 | 10 | 12 | 16;

export type OutputMode = 'mode_a' | 'mode_b' | 'mode_c';

export type DiagramType =
  | 'circuit'
  | 'electronic'
  | 'logic'
  | 'control'
  | 'flowchart'
  | 'fbd'
  | 'sfd_bmd'
  | 'thermodynamic'
  | 'hydraulic'
  | 'structural'
  | 'mechanism'
  | 'graph'
  | 'network'
  | 'signal'
  | 'smith_chart'
  | 'bode_plot'
  | 'nyquist_plot'
  | 'pole_zero'
  | 'xy_plot';

export type DiagramElementType =
  | 'line'
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'voltage_source'
  | 'current_source'
  | 'ground'
  | 'node'
  | 'diode'
  | 'opamp'
  | 'transistor'
  | 'gate'
  | 'block'
  | 'force_arrow'
  | 'support'
  | 'udl'
  | 'curve'
  | 'dimension'
  | 'hatch_rect'
  | 'text';

export interface DiagramPoint {
  x: number;
  y: number;
}

export interface SmithChartPoint {
  id?: string;
  r: number;
  x: number;
  label: string;
  kind?: 'z' | 'y' | 'match';
}

export interface SmithChartArc {
  fromR: number;
  fromX: number;
  toR: number;
  toX: number;
  fromKind?: 'z' | 'y' | 'match';
  toKind?: 'z' | 'y' | 'match';
  arcType?: 'constant_r' | 'constant_x' | 'constant_vswr' | 'inversion' | 'straight';
  label?: string;
}

export interface SmithChartSpec {
  z0?: number;
  mode?: 'impedance' | 'admittance' | 'immittance';
  vswrCircles?: Array<{ vswr: number; label?: string }>;
  points: SmithChartPoint[];
  arcs?: SmithChartArc[];
  annotations?: string[];
}

export interface BodeFactor {
  w: number;
  multiplicity?: number;
  rhp?: boolean;
  damping?: number;
  label?: string;
}

export interface BodePlotSpec {
  omegaMin?: number;
  omegaMax?: number;
  kGain?: number;
  dcGainDb?: number;
  systemType?: number;
  zeros?: BodeFactor[];
  poles?: BodeFactor[];
  timeDelaySec?: number;
  showAsymptotic?: boolean;
  gainCrossoverW?: number;
  phaseCrossoverW?: number;
  gainMarginDb?: number;
  phaseMarginDeg?: number;
  annotations?: string[];
}

export interface XYPlotSeries {
  name: string;
  color?: 'default' | 'force' | 'accent' | 'moment' | 'reaction';
  dashed?: boolean;
  fill?: boolean;
  smooth?: boolean;
  points: Array<{ x: number; y: number; label?: string }>;
}

export interface XYPlotSpec {
  xLabel: string;
  yLabel: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  xLog?: boolean;
  yLog?: boolean;
  showZeroAxes?: boolean;
  series: XYPlotSeries[];
  markers?: Array<{ x: number; y: number; label: string; color?: 'default' | 'force' | 'accent' }>;
  vLines?: Array<{ x: number; label?: string; dashed?: boolean }>;
  hLines?: Array<{ y: number; label?: string; dashed?: boolean }>;
}

export interface PolarPlotSpec {
  variant?: 'nyquist' | 'polar' | 'phasor' | 'radiation';
  maxRadius?: number;
  showUnitCircle?: boolean;
  markMinusOne?: boolean;
  curves?: Array<{
    name?: string;
    color?: 'default' | 'force' | 'accent';
    dashed?: boolean;
    arrowMid?: boolean;
    points: Array<{ r: number; angleDeg: number; label?: string }>;
  }>;
  vectors?: Array<{
    r: number;
    angleDeg: number;
    label: string;
    color?: 'default' | 'force' | 'accent' | 'reaction';
  }>;
}

export interface PoleZeroPlotSpec {
  domain?: 's' | 'z';
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  poles: Array<{ re: number; im: number; label?: string }>;
  zeros?: Array<{ re: number; im: number; label?: string }>;
  loci?: Array<{
    points: Array<{ re: number; im: number }>;
    label?: string;
    dashed?: boolean;
  }>;
}

export interface EngineeringChartSpec {
  kind: 'smith_chart' | 'bode_plot' | 'xy_plot' | 'polar_plot' | 'pole_zero';
  smithChart?: SmithChartSpec;
  bodePlot?: BodePlotSpec;
  xyPlot?: XYPlotSpec;
  polarPlot?: PolarPlotSpec;
  poleZeroPlot?: PoleZeroPlotSpec;
}

export interface DiagramElement {
  type: DiagramElementType;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  w?: number;
  h?: number;
  r?: number;
  offset?: number;
  height?: number;
  label?: string;
  value?: string;
  text?: string;
  style?: 'solid' | 'dashed' | 'axis' | 'beam';
  kind?: string;
  gateType?: 'AND' | 'OR' | 'NOT' | 'NAND' | 'NOR' | 'XOR';
  shape?: 'rect' | 'rounded' | 'diamond' | 'sum' | 'circle';
  color?: 'default' | 'force' | 'reaction' | 'moment' | 'current' | 'accent';
  arrowStart?: boolean;
  arrowEnd?: boolean;
  arrowMid?: boolean;
  filled?: boolean;
  smooth?: boolean;
  closed?: boolean;
  fill?: boolean;
  dashed?: boolean;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  points?: DiagramPoint[];
}

export interface EngineeringDiagram {
  title: string;
  diagramType: DiagramType;
  caption: string;
  elements: DiagramElement[];
  chartSpec?: EngineeringChartSpec;
}

export interface GivenItem {
  symbol: string;
  value: string;
  unit: string;
  description: string;
}

export interface FormulaItem {
  name: string;
  latex: string;
  handwrittenText: string;
  variablesNote: string;
}

export interface SolutionStep {
  stepTitle: string;
  explanation: string;
  latexEquation?: string;
  handwrittenEquation?: string;
  keyTermToUnderline?: string;
  intermediateResult?: string;
  diagram?: EngineeringDiagram;
}

export interface ExamTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface IndexedQuestion {
  id: string;
  paperLabel: string;
  questionNumber: string;
  questionStatement: string;
  marks: number;
  questionType: 'numerical' | 'theory' | 'derivation' | 'circuit_design' | 'hybrid';
  needsVisualRef?: boolean;
}

export interface SolvedQuestion {
  sourceId?: string;
  paperLabel?: string;
  questionNumber: string;
  questionStatement: string;
  branch: string;
  marks: number;
  questionType: 'numerical' | 'theory' | 'derivation' | 'circuit_design' | 'hybrid';
  givenData: GivenItem[];
  toFind: string[];
  relevantTheory: string;
  requiredFormulas: FormulaItem[];
  diagrams: EngineeringDiagram[];
  solutionSteps: SolutionStep[];
  tables: ExamTable[];
  finalAnswer: {
    summaryText: string;
    latexResult?: string;
    handwrittenResult: string;
    verificationNote?: string;
  };
  conclusion: string;
  examinerMarkingScheme: string[];
}

export interface ExamPaperSolution {
  id: string;
  createdAt: string;
  paperTitle: string;
  detectedBranch: string;
  requestedMarks: MarksValue;
  questions: SolvedQuestion[];
  indexedQuestions?: IndexedQuestion[];
}

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // base64 without data: prefix
  previewUrl?: string;
}
