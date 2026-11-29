// What a new school does first, in order. Each step's "Show me" opens the page with
// ?show=<key>; the Pointer then points a hand at the matching element (sel).
export type SetupKey = "year" | "classes" | "teachers" | "staff-logins" | "class-teacher" | "fees" | "add-student" | "make-logins" | "whatsapp";

export const SETUP_STEPS: { key: SetupKey; title: string; who: string; href: string; sel: string; tip: string; optional?: boolean }[] = [
  { key: "year", title: "Set the school year", who: "Principal", href: "/settings/year", sel: '[data-guide="year"]', tip: "Type the year (e.g. 2026-27) and its dates, then Save." },
  { key: "classes", title: "Add classes and sections", who: "Principal", href: "/principal/classes?tab=classes", sel: "#add-class", tip: "Pick the classes you run and how many sections each has." },
  { key: "teachers", title: "Add your teachers", who: "Principal", href: "/principal/staff", sel: "#add", tip: "Name and mobile number of each teacher." },
  { key: "staff-logins", title: "Give teachers their login", who: "Principal", href: "/principal/staff", sel: '[data-guide="create-login"]', tip: "Press Create login next to each name and hand them the password." },
  { key: "class-teacher", title: "Choose a class teacher for each section", who: "Principal", href: "/principal/classes?tab=classes", sel: 'select[name="teacher_id"]', tip: "Pick the teacher, then Save. They add the children of that class." },
  { key: "fees", title: "Set the fee for each class", who: "Principal or accountant", href: "/accounts/setup", sel: '[data-guide="fees"]', tip: "Monthly fee and other heads, in rupees." },
  { key: "add-student", title: "Teachers add their children", who: "Each class teacher, on the phone", href: "/teacher/class/students", sel: '[data-guide="add-student"]', tip: "Name, father, father's mobile and a camera photo. One child at a time." },
  { key: "make-logins", title: "Make student and parent logins", who: "Class teacher or principal", href: "/teacher/class/students", sel: '[data-guide="make-logins"]', tip: "One press makes every login for the class. Print slips or send on WhatsApp." },
  { key: "whatsapp", title: "Connect WhatsApp (optional)", who: "Principal", href: "/whatsapp", sel: "main h1", tip: "So absence and fee messages go out by themselves.", optional: true },
];

export const showHref = (href: string, key: string) => `${href}${href.includes("?") ? "&" : "?"}show=${key}`;
