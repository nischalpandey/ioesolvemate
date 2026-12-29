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
  | 'signal';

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
