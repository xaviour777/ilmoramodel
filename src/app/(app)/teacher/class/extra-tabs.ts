// Tabs under "Students" (My class): the class list and logins first, then results, extra help and parents.
// Test analysis and practice rules still open from their links but are kept off the tab row.
export const classTabs = (section: string, passport = true) => [
  { id: "students", label: "Students", href: `/teacher/class/students?section=${section}` },
  { id: "grades", label: "Results", href: `/teacher/class?section=${section}&tab=grades` },
  { id: "remedial", label: "Extra help", href: `/teacher/class?section=${section}&tab=remedial` },
  { id: "dues", label: "Fees due", href: `/teacher/class/dues?section=${section}` },
  { id: "certificates", label: "Certificates", href: `/teacher/class/certificates?section=${section}` },
  { id: "message", label: "Message parents", href: `/teacher/class?section=${section}&tab=message` },
  ...(passport ? [{ id: "passport", label: "Passport", href: `/teacher/class/passport?section=${section}` }] : []),
];
