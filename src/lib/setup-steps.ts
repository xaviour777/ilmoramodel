// What each person does first after their first login, in order. Each step's "Show me"
// opens the page with ?show=<key>; the Pointer then points a hand at the element (sel).
export type StartRole = "principal" | "teacher" | "accountant" | "parent" | "student";
export type StartStep = { key: string; title: string; who?: string; href: string; sel: string; tip: string; optional?: boolean };

const PASSWORD: StartStep = { key: "password", title: "Change your password", href: "/profile", sel: '[data-guide="password"]', tip: "Type a new password you will remember, then press Change password." };

export const START_STEPS: Record<StartRole, StartStep[]> = {
  principal: [
    { key: "year", title: "Set the school year", who: "Principal", href: "/settings/year", sel: '[data-guide="year"]', tip: "Type the year (e.g. 2026-27) and its dates, then Save." },
    { key: "classes", title: "Add classes and sections", who: "Principal", href: "/principal/classes?tab=classes", sel: "#add-class", tip: "Pick the classes you run and how many sections each has." },
    { key: "teachers", title: "Add your teachers", who: "Principal", href: "/principal/staff", sel: "#add", tip: "Name and mobile number of each teacher." },
    { key: "staff-logins", title: "Give teachers their login", who: "Principal", href: "/principal/staff", sel: '[data-guide="create-login"]', tip: "Press Create login next to each name and hand them the password." },
    { key: "class-teacher", title: "Choose a class teacher for each section", who: "Principal", href: "/principal/classes?tab=classes", sel: 'select[name="teacher_id"]', tip: "Pick the teacher, then Save. They add the children of that class." },
    { key: "fees", title: "Set the fee for each class", who: "Principal or accountant", href: "/accounts/setup", sel: '[data-guide="fees"]', tip: "Monthly fee and other heads, in rupees." },
    { key: "add-student", title: "Teachers add their children", who: "Each class teacher, on the phone", href: "/teacher/class/students", sel: '[data-guide="add-student"]', tip: "Scan the B-form or type the name, father and mobile, and take a photo. One child at a time." },
    { key: "make-logins", title: "Make student and parent logins", who: "Class teacher or principal", href: "/teacher/class/students", sel: '[data-guide="make-logins"]', tip: "One press makes every login for the class. Print slips or send on WhatsApp." },
    { key: "whatsapp", title: "Connect WhatsApp (optional)", who: "Principal", href: "/whatsapp", sel: "main h1", tip: "So absence and fee messages go out by themselves.", optional: true },
  ],
  teacher: [
    PASSWORD,
    { key: "my-record", title: "Complete your profile", href: "/profile", sel: '[data-guide="my-record"]', tip: "CNIC, joining date, qualification and salary account. Then press Save my record." },
    { key: "add-student", title: "Add the children of your class", href: "/teacher/class/students", sel: '[data-guide="add-student"]', tip: "Scan the B-form or type the name, father and mobile, and take a photo. One child at a time." },
    { key: "make-logins", title: "Make logins for your class", href: "/teacher/class/students", sel: '[data-guide="make-logins"]', tip: "One press makes every student and parent login. Print slips or send on WhatsApp." },
    { key: "t-attendance", title: "Mark today's attendance", href: "/teacher", sel: '[data-guide="t-attendance"]', tip: "Everyone starts as present. Tap the absent children, then Submit." },
    { key: "t-homework", title: "Give the first homework", href: "/teacher/homework", sel: '[data-guide="t-homework"]', tip: "Write the task and due date. Every parent sees it on the phone." },
  ],
  accountant: [
    PASSWORD,
    { key: "fees", title: "Set the fee for each class", href: "/accounts/setup", sel: '[data-guide="fees"]', tip: "Monthly fee and other heads, in rupees." },
    { key: "a-challans", title: "Make this month's challans", href: "/accounts/setup", sel: '[data-guide="a-challans"]', tip: "Pick the month and press Make challans. Then print them." },
    { key: "a-payment", title: "Take a fee payment", href: "/accounts", sel: '[data-guide="a-find"]', tip: "Find the family by name or phone, then record Cash, JazzCash or Easypaisa." },
    { key: "a-reminders", title: "Send fee reminders", href: "/accounts/messages", sel: "main h1", tip: "Queue WhatsApp or SMS reminders for families who still owe." },
  ],
  parent: [
    PASSWORD,
    { key: "p-today", title: "See your child's day", href: "/parent", sel: "main h1", tip: "Attendance, homework and messages from school, every day." },
    { key: "p-fees", title: "Check fees and pay", href: "/parent/fees", sel: "#pay", tip: "Pay by JazzCash or Easypaisa and send the transaction ID here." },
  ],
  student: [
    PASSWORD,
    { key: "s-today", title: "Open My Learning Space", href: "/student", sel: "main h1", tip: "Today's homework, tests and goals." },
    { key: "s-tutor", title: "Ask the homework tutor", href: "/student/tutor", sel: "main h1", tip: "Stuck on homework? The tutor explains step by step." },
  ],
};

export const ALL_STEPS: StartStep[] = Object.values(START_STEPS).flat();
export const showHref = (href: string, key: string) => `${href}${href.includes("?") ? "&" : "?"}show=${key}`;
