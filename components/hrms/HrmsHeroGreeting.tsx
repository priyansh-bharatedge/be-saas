"use client";

import { useEffect, useState } from "react";
import {
  MOTIVATIONAL_QUOTES,
  getDailyQuoteIndex,
} from "@/lib/hrms/daily-quotes";

interface HrmsHeroGreetingProps {
  fullName: string;
  initialHour: number;
  initialQuoteIndex: number;
  badgeText?: string;
}

function resolveGreeting(hour: number): string {
  if (hour >= 5 && hour <= 11) {
    return "Good Morning";
  }
  if (hour >= 12 && hour <= 16) {
    return "Good Afternoon";
  }
  if (hour >= 17 && hour <= 20) {
    return "Good Evening";
  }
  return "Working Late";
}

export default function HrmsHeroGreeting({
  fullName,
  initialHour,
  initialQuoteIndex,
}: HrmsHeroGreetingProps) {
  const [currentHour, setCurrentHour] = useState<number>(initialHour);
  const [quoteIdx, setQuoteIdx] = useState<number>(initialQuoteIndex);

  useEffect(() => {
    const syncNow = () => {
      const now = new Date();
      setCurrentHour(now.getHours());
      setQuoteIdx(getDailyQuoteIndex(now));
    };

    syncNow();
    const timer = setInterval(syncNow, 60_000);

    return () => clearInterval(timer);
  }, []);

  const greetingLabel = resolveGreeting(currentHour);
  const quote = MOTIVATIONAL_QUOTES[quoteIdx] || MOTIVATIONAL_QUOTES[0];

  return (
    <div className="min-w-0 flex-1">
      <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
        {greetingLabel},{" "}
        <span className="text-[#4B7786] dark:text-[#ACCAD5]">{fullName}</span>
      </h1>

      <p
        title={`"${quote.text}" — ${quote.author}`}
        className="text-base text-slate-600 dark:text-slate-300 italic truncate mt-1.5"
      >
        &ldquo;{quote.text}&rdquo; &mdash; {quote.author}
      </p>
    </div>
  );
}
