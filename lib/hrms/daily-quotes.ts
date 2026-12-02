export interface MotivationalQuote {
  text: string;
  author: string;
  theme: string;
}

export const MOTIVATIONAL_QUOTES: MotivationalQuote[] = [
  {
    text: "Consistency turns small daily improvements into remarkable long-term results.",
    author: "Robin Sharma",
    theme: "Consistency",
  },
  {
    text: "Great things in business are never done by one person; they're done by a team of people.",
    author: "Steve Jobs",
    theme: "Teamwork",
  },
  {
    text: "Ownership is taking responsibility for the outcome, not just the effort.",
    author: "Jocko Willink",
    theme: "Ownership",
  },
  {
    text: "Focus is saying no to a hundred good ideas so the great one can thrive.",
    author: "Greg McKeown",
    theme: "Focus",
  },
  {
    text: "Excellence is not an act, but a habit practiced deliberately every single day.",
    author: "Will Durant",
    theme: "Excellence",
  },
  {
    text: "Do not wait for extraordinary opportunities. Seize common occasions and make them great.",
    author: "Orison Swett Marden",
    theme: "Growth",
  },
  {
    text: "Alone we can do so little; together we can do so much.",
    author: "Helen Keller",
    theme: "Teamwork",
  },
  {
    text: "Success is the sum of small efforts, repeated day in and day out.",
    author: "Robert Collier",
    theme: "Consistency",
  },
  {
    text: "Clarity precedes mastery. Know what matters today and give it your undivided energy.",
    author: "Cal Newport",
    theme: "Focus",
  },
  {
    text: "Quality means doing it right when no one is looking.",
    author: "Henry Ford",
    theme: "Ownership",
  },
  {
    text: "Growth begins the moment we step outside routine comfort and commit to learning.",
    author: "Carol Dweck",
    theme: "Growth",
  },
  {
    text: "The secret of getting ahead is getting started—and finishing what you begin.",
    author: "Mark Twain",
    theme: "Execution",
  },
  {
    text: "Trust is built in drops through everyday reliability and transparent communication.",
    author: "Stephen Covey",
    theme: "Trust",
  },
  {
    text: "Discipline weighs ounces, while regret weighs tons. Show up with purpose today.",
    author: "Jim Rohn",
    theme: "Discipline",
  },
  {
    text: "Leadership is not about being in charge; it is about taking care of those in your charge.",
    author: "Simon Sinek",
    theme: "Leadership",
  },
  {
    text: "Amateurs wait for inspiration; the rest of us just get up and go to work.",
    author: "Stephen King",
    theme: "Consistency",
  },
  {
    text: "What gets measured and cared for improves; what gets shared gets multiplied.",
    author: "Peter Drucker",
    theme: "Management",
  },
  {
    text: "High standards are contagious—one person caring deeply raises the bar for the whole team.",
    author: "Satya Nadella",
    theme: "Culture",
  },
  {
    text: "Simplicity is about subtracting the obvious and adding the meaningful.",
    author: "John Maeda",
    theme: "Focus",
  },
  {
    text: "Every client interaction is an opportunity to build enduring trust.",
    author: "Ken Blanchard",
    theme: "Service",
  },
  {
    text: "Energy flows where attention goes; invest today's hours in high-impact work.",
    author: "Tony Robbins",
    theme: "Focus",
  },
  {
    text: "Progress is rarely linear—keep compounding your craft one milestone at a time.",
    author: "James Clear",
    theme: "Growth",
  },
  {
    text: "The strength of the team is each individual member; the strength of each member is the team.",
    author: "Phil Jackson",
    theme: "Teamwork",
  },
  {
    text: "Act as if what you do makes a difference. It does.",
    author: "William James",
    theme: "Ownership",
  },
  {
    text: "Plans are nothing; planning and decisive execution are everything.",
    author: "Dwight D. Eisenhower",
    theme: "Execution",
  },
  {
    text: "Stay curious, stay humble, and let reliable delivery speak louder than promises.",
    author: "Ratan Tata",
    theme: "Leadership",
  },
  {
    text: "Momentum builds the instant preparation meets consistent follow-through.",
    author: "Angela Duckworth",
    theme: "Perseverance",
  },
  {
    text: "Well done is better than well said.",
    author: "Benjamin Franklin",
    theme: "Execution",
  },
  {
    text: "Make each day your masterpiece by caring about the smallest details.",
    author: "John Wooden",
    theme: "Excellence",
  },
  {
    text: "Feedback is the breakfast of champions—welcome it, learn fast, and level up.",
    author: "Ken Blanchard",
    theme: "Growth",
  },
  {
    text: "True productivity is not doing more things; it is doing the right things well.",
    author: "Tim Ferriss",
    theme: "Focus",
  },
  {
    text: "Accountability breeds response-ability: we shape tomorrow with the standards we keep today.",
    author: "Stephen Covey",
    theme: "Ownership",
  },
  {
    text: "Kindness and competence together create an unstoppable workplace culture.",
    author: "Brené Brown",
    theme: "Culture",
  },
  {
    text: "Dream big, start small, iterate continuously, and celebrate real progress.",
    author: "Reid Hoffman",
    theme: "Growth",
  },
  {
    text: "Precision, patience, and persistence turn complex goals into effortless habits.",
    author: "N. R. Narayana Murthy",
    theme: "Excellence",
  },
];

/**
 * Computes the IST (Asia/Kolkata) calendar day-of-year (1..366) and current hour (0..23).
 */
export function getIstDateClockInfo(now: Date = new Date()): {
  hour: number;
  dayOfYear: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hour12: false,
  }).formatToParts(now);

  const getNum = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = getNum("year") || now.getFullYear();
  const month = getNum("month") || now.getMonth() + 1;
  const day = getNum("day") || now.getDate();
  const rawHour = getNum("hour");
  const hour = rawHour === 24 ? 0 : rawHour;

  const startOfYearUtc = Date.UTC(year, 0, 0);
  const currentDayUtc = Date.UTC(year, month - 1, day);
  const dayOfYear = Math.floor((currentDayUtc - startOfYearUtc) / 86_400_000);

  return { hour, dayOfYear };
}

/**
 * Deterministically picks today's Quote of the Day using IST dayOfYear % quotes.length.
 */
export function getDailyQuoteIndex(now: Date = new Date()): number {
  const { dayOfYear } = getIstDateClockInfo(now);
  return dayOfYear % MOTIVATIONAL_QUOTES.length;
}
