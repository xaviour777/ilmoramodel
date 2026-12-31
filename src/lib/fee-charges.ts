export const FEE_CHARGES = [
  { kind: "monthly", label: "Monthly School Fee", match: /monthly|tuition/i, name: "Monthly School Fee", monthly: true, priority: 10 },
  { kind: "paper", label: "Paper Fund", match: /paper/i, name: "Paper Fund", monthly: true, priority: 20 },
  { kind: "exam", label: "Exam Fee", match: /exam/i, name: "Exam Fee", monthly: false, priority: 30 },
  { kind: "absent", label: "Absent Fine", match: /absent/i, name: "Absent Fine", monthly: false, priority: 40 },
] as const;
export type FeeChargeKind = (typeof FEE_CHARGES)[number]["kind"];
