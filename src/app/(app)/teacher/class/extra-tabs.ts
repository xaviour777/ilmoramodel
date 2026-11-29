// Extra tabs under "My class": students and logins, Model Passport approvals (when the module is on) and practice rules.
export const classExtraTabs = (section: string, passport = true) => [
  { id: "students", label: "Students", href: `/teacher/class/students?section=${section}` },
  ...(passport ? [{ id: "passport", label: "Passport", href: `/teacher/class/passport?section=${section}` }] : []),
  { id: "practice", label: "Practice rules", href: `/teacher/class/practice?section=${section}` },
];
