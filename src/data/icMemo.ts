/** Example content for the IC memo tab: a cover, then slides made of editable text, tables and a bar chart (Figma 1849:20396, cover 1522:8096). */

export type MemoText = { id: string; kind: 'text'; text: string; bold?: boolean; italic?: boolean };
/** `pill` names a column whose cells render as small level pills (e.g. High / Medium / Low). */
export type MemoTable = { id: string; kind: 'table'; columns: string[]; rows: string[][]; pill?: number };
export type MemoChart = {
  id: string;
  kind: 'chart';
  ticks: string[];
  bars: { label: string; width: number; tone: 'primary' | 'range' | 'secondary'; offset?: number }[];
};
export type MemoKpis = { id: string; kind: 'kpis'; items: { value: string; label: string; note: string }[] };
/** Vertical bars, e.g. revenue by year. Projected years render lighter. */
export type MemoBars = { id: string; kind: 'bars'; title: string; items: { label: string; value: number; display: string; projected?: boolean }[] };
export type MemoPillars = { id: string; kind: 'pillars'; items: { title: string; text: string }[] };
export type MemoTimeline = { id: string; kind: 'timeline'; items: { year: string; text: string }[] };
export type MemoCallout = { id: string; kind: 'callout'; label: string; text: string };
/** Two or more blocks side by side, sharing the width equally. */
export type MemoRow = { id: string; kind: 'row'; blocks: MemoBlock[] };
export type MemoBlock = MemoText | MemoTable | MemoChart | MemoKpis | MemoBars | MemoPillars | MemoTimeline | MemoCallout | MemoRow;

export type MemoCover = { stage: string; summary: string; note: string };
export type MemoSlide = { id: string; eyebrow: string; title: string; blocks: MemoBlock[]; cover?: MemoCover };

const TABLE_ROWS = [
  ['Entry EV', '₹ 2,600 cr', '20.0x FY26E / 18.0x FY27E reported EBITDA; 17.6x FY27E sustainable'],
  ['Negotiated discount to ask', '35%', 'Mgmt ask: ₹4,000 Cr / 28x FY27E; PI hold: ₹2,600 Cr / 18x'],
  ['Discount to listed median', '27%', 'Listed FY27E median 24.7x; closest peer Jupiter 22.4x'],
  ['Gross IRR', 'Mgmt: ~25%; PI est: 24.5% base', '5-yr hold to FY30E'],
  ['MOIC', 'Mgmt: 3.0x; PI est: 3.0x base', '₹300 Cr → ~₹893 Cr'],
];

export const initialSlides = (): MemoSlide[] => [
  {
    id: 's1',
    eyebrow: 'Cover',
    title: 'Romsons Group Private Limited',
    blocks: [],
    cover: {
      stage: 'Stage: First-cut IC memo (initial deal screen, pre-diligence; no IM, financial model or term sheet available)',
      summary:
        'Indian manufacturer of medical devices and disposables: urology catheters, surgical consumables and patient-care products, sold to hospitals across India and exported to 65–75 countries. Founded in 1952, the company runs its own manufacturing and a distribution network with warehouses in every state capital.',
      note: 'Strictly private and confidential',
    },
  },
  {
    id: 's2',
    eyebrow: 'Company profile',
    title: 'Company at a glance',
    blocks: [
      {
        id: 's2-intro',
        kind: 'text',
        text: 'Lenskart is the definitive market leader in the organized eyewear retail market in India, with an estimated market share of ~30%. This is significantly ahead of its main organized competitor, Titan Eyeplus, which holds an estimated ~15% market share.\nThis leadership has been driven by Lenskart’s strong omnichannel presence, vertically integrated supply chain, and aggressive investments in technology, branding, and customer experience',
      },
      {
        id: 's2-portfolio',
        kind: 'text',
        text: 'The company’s portfolio is dominated by its own private label brands (e.g., Vincent Chase for fast fashion, John Jacobs for premium). This strategy allows for higher gross margins and greater control over product trends.',
      },
      { id: 's2-table', kind: 'table', columns: ['Metric', 'Value in Cr', 'Context'], rows: TABLE_ROWS },
    ],
  },
  {
    id: 's3',
    eyebrow: 'Market analysis',
    title: 'Market analysis',
    blocks: [
      {
        id: 's3-intro',
        kind: 'text',
        text: 'Lenskart is the definitive market leader in the organized eyewear retail market in India, with an estimated market share of ~30%. This is significantly ahead of its main organized competitor, Titan Eyeplus, which holds an estimated ~15% market share.\nThis leadership has been driven by Lenskart’s strong omnichannel presence, vertically integrated supply chain, and aggressive investments in technology, branding, and customer experience.',
      },
      {
        id: 's3-chart',
        kind: 'chart',
        ticks: ['0%', '5%', '10%', '15%', '20%', '25%'],
        bars: [
          { label: 'Lenskart 16.1%', width: 16.1, tone: 'primary' },
          { label: 'Peer 20–23% (uncited)', width: 3, offset: 20, tone: 'range' },
          { label: 'Titan eyeplus 9.81%', width: 9.81, tone: 'secondary' },
        ],
      },
    ],
  },
  {
    id: 's4',
    eyebrow: 'Financials',
    title: 'Financial snapshot',
    blocks: [
      {
        id: 's4-kpis',
        kind: 'kpis',
        items: [
          { value: '₹1,140 Cr', label: 'Revenue, FY25', note: '+17% YoY' },
          { value: '14.8%', label: 'EBITDA margin', note: '+180 bps YoY' },
          { value: '38%', label: 'Export share', note: '65+ countries' },
          { value: '₹62 Cr', label: 'Net cash', note: 'No term debt' },
        ],
      },
      {
        id: 's4-row',
        kind: 'row',
        blocks: [
          {
            id: 's4-bars',
            kind: 'bars',
            title: 'Revenue, ₹ Cr',
            items: [
              { label: 'FY22', value: 680, display: '680' },
              { label: 'FY23', value: 790, display: '790' },
              { label: 'FY24', value: 975, display: '975' },
              { label: 'FY25', value: 1140, display: '1,140' },
              { label: 'FY26E', value: 1330, display: '1,330', projected: true },
              { label: 'FY27E', value: 1540, display: '1,540', projected: true },
            ],
          },
          {
            id: 's4-text',
            kind: 'text',
            text: 'Revenue has compounded at 19% a year since FY22, led by exports and the patient-care range.\n\nMargins widened as the Agra plant reached full utilisation. Management expects 17% EBITDA by FY28E; our base case holds at 16%.',
          },
        ],
      },
    ],
  },
  {
    id: 's5',
    eyebrow: 'Investment thesis',
    title: 'Why we would invest',
    blocks: [
      {
        id: 's5-intro',
        kind: 'text',
        text: 'A 70-year brand in hospital consumables with a cost position few domestic peers can match, and three clear ways to grow from here.',
      },
      {
        id: 's5-pillars',
        kind: 'pillars',
        items: [
          {
            title: 'Category leadership',
            text: '~22% share in urology catheters, supplied to 4,000+ hospitals through a network that reaches every state capital.',
          },
          { title: 'Export engine', text: 'Exports grew 19% last year across 65+ countries, with CE marks already in place for the top 20 SKUs.' },
          { title: 'Margin runway', text: 'Patient-care products carry 6–8 points more margin and are on track to pass 30% of revenue by FY28E.' },
        ],
      },
      {
        id: 's5-ask',
        kind: 'callout',
        label: 'IC ask',
        text: 'Approve ₹300 Cr for an 11.5% stake at ₹2,600 Cr EV, subject to confirmatory diligence.',
      },
    ],
  },
  {
    id: 's6',
    eyebrow: 'Key risks',
    title: 'Key risks and mitigants',
    blocks: [
      {
        id: 's6-intro',
        kind: 'text',
        text: 'Most of the risk sits in customer concentration and promoter governance, neither of which the data room covers yet. Both are diligence items, not deal-breakers, but they decide whether the 24.5% base-case IRR holds.',
      },
      {
        id: 's6-table',
        kind: 'table',
        columns: ['Risk', 'Impact', 'Mitigant'],
        pill: 1,
        rows: [
          ['Customer concentration', 'High', 'Ask for a customer-level revenue split before IC'],
          ['Promoter background', 'Medium', 'Complete the founder background check'],
          ['Raw material prices', 'Medium', 'Pass-through clauses in large hospital contracts'],
          ['Regulatory approvals', 'Low', 'CDSCO and CE marks in place for top 20 SKUs'],
        ],
      },
    ],
  },
  {
    id: 's7',
    eyebrow: 'Company history',
    title: 'Seven decades of building',
    blocks: [
      {
        id: 's7-timeline',
        kind: 'timeline',
        items: [
          { year: '1952', text: 'Founded in Agra as Romsons Scientific and Surgical Industries' },
          { year: '1977', text: 'Incorporated as a private limited company' },
          { year: '1998', text: 'First export order; today ships to 65+ countries' },
          { year: '2014', text: 'Fourth plant opens, doubling catheter capacity' },
          { year: '2024', text: 'CE marks secured for the top 20 SKUs' },
        ],
      },
      {
        id: 's7-row',
        kind: 'row',
        blocks: [
          {
            id: 's7-next',
            kind: 'text',
            text: 'Next steps before IC\n• Customer-level revenue split\n• Founder background check\n• Plant visit in Agra',
          },
          {
            id: 's7-owner',
            kind: 'callout',
            label: 'Timeline',
            text: 'Confirmatory diligence runs four weeks, with the IC meeting targeted for 14 January.',
          },
        ],
      },
    ],
  },
];

/** What "Tidy up" leaves behind: the same copy cut into tidy paragraphs. */
export const TIDY_TEXT =
  'This leadership has been driven by Lenskart’s strong omnichannel presence, vertically integrated supply chain, and aggressive investments in technology, enabling the company to deliver a seamless customer experience across online and offline channels, maintain greater control over product quality and costs, streamline operational efficiencies, and scale its business rapidly. Its focus on innovation, efficient distribution, and customer-centric solutions has further strengthened its competitive positioning and reinforced its leadership in the eyewear market.\n\nAdditionally, its expanding retail footprint and continued focus on product innovation have enabled Lenskart to strengthen brand loyalty, capture a larger share of the market, and drive sustainable long-term growth.';
