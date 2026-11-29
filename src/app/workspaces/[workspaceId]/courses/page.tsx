"use client";

import * as React from "react";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { useAutoTranslate } from "@/hooks/use-auto-translate";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Course = {
  id: string;
  title: string;
  pastor: string;
  subtitle: string;
  category: string;
};

const COURSE_ROWS: Array<{ title: string; courses: Course[] }> = [
  {
    title: "Featured",
    courses: [
      {
        id: "featured-1",
        title: "Foundations of Faith",
        pastor: "Pastor James",
        subtitle: "A practical walk through core beliefs.",
        category: "Featured",
      },
      {
        id: "featured-2",
        title: "Prayer That Changes Things",
        pastor: "Pastor Maria",
        subtitle: "Build a daily rhythm of prayer.",
        category: "Featured",
      },
      {
        id: "featured-3",
        title: "Leading Small Groups",
        pastor: "Pastor Daniel",
        subtitle: "Care, structure, and healthy community.",
        category: "Featured",
      },
      {
        id: "featured-4",
        title: "Reading the Bible Well",
        pastor: "Pastor Sarah",
        subtitle: "Interpretation basics for everyday readers.",
        category: "Featured",
      },
    ],
  },
  {
    title: "Popular",
    courses: [
      {
        id: "popular-1",
        title: "Discipleship 101",
        pastor: "Pastor James",
        subtitle: "Step-by-step discipleship practices.",
        category: "Popular",
      },
      {
        id: "popular-2",
        title: "Serving With Joy",
        pastor: "Pastor Maria",
        subtitle: "Sustainable serving without burnout.",
        category: "Popular",
      },
      {
        id: "popular-3",
        title: "How to Share Your Faith",
        pastor: "Pastor Daniel",
        subtitle: "Simple, confident conversations.",
        category: "Popular",
      },
      {
        id: "popular-4",
        title: "Marriage & Family",
        pastor: "Pastor Sarah",
        subtitle: "Building a Christ-centered home.",
        category: "Popular",
      },
    ],
  },
  {
    title: "New From Pastors",
    courses: [
      {
        id: "new-1",
        title: "Spiritual Gifts",
        pastor: "Pastor James",
        subtitle: "Discover and practice your gifts.",
        category: "New",
      },
      {
        id: "new-2",
        title: "Worship & Wonder",
        pastor: "Pastor Maria",
        subtitle: "Living a worshipful life.",
        category: "New",
      },
      {
        id: "new-3",
        title: "Mentoring Others",
        pastor: "Pastor Daniel",
        subtitle: "Multiplying leaders with care.",
        category: "New",
      },
      {
        id: "new-4",
        title: "Peace in Anxiety",
        pastor: "Pastor Sarah",
        subtitle: "Tools for peace and resilience.",
        category: "New",
      },
    ],
  },
];

function CoursePoster({ course }: { course: Course }) {
  const translatedTitle = useAutoTranslate(course.title);
  const translatedPastor = useAutoTranslate(course.pastor);
  const translatedSubtitle = useAutoTranslate(course.subtitle);

  return (
    <Card
      className={cn(
        "shrink-0",
        "w-44 sm:w-48 md:w-52",
        "p-0 py-0",
        "bg-card/60",
        "border-border",
        "overflow-hidden",
        "transition-colors",
        "hover:bg-muted/40"
      )}
    >
      <div className="p-3">
        <div className={cn("rounded-md border border-border bg-muted/30", "aspect-[2/3]")} />
        <div className="mt-3 min-w-0">
          <div className="text-sm font-semibold truncate">{translatedTitle}</div>
          <div className="text-xs text-muted-foreground truncate">{translatedPastor}</div>
          <div className="mt-1 text-xs text-muted-foreground line-clamp-2">
            {translatedSubtitle}
          </div>
        </div>
      </div>
    </Card>
  );
}

function CourseRow({ title, courses }: { title: string; courses: Course[] }) {
  const translatedRowTitle = useAutoTranslate(title);

  return (
    <section className="space-y-2">
      <div className="flex items-end justify-between">
        <h2 className="text-base font-semibold">{translatedRowTitle}</h2>
      </div>

      <div className="-mx-4 px-4">
        <div className="flex gap-3 overflow-x-auto pb-2">
          {courses.map((course) => (
            <CoursePoster key={course.id} course={course} />
          ))}
        </div>
      </div>
    </section>
  );
}

export default function CoursesPage() {
  const workspaceId = useWorkspaceId();

  const title = useAutoTranslate("Courses");
  const subtitle = useAutoTranslate("Browse courses offered by pastors in this workspace.");
  const workspaceLabel = useAutoTranslate(`Workspace: ${workspaceId}`);

  return (
    <div className="h-full flex flex-col">
      <div className="border-b border-border bg-background px-4 py-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        {COURSE_ROWS.map((row) => (
          <CourseRow key={row.title} title={row.title} courses={row.courses} />
        ))}

        <div className="text-xs text-muted-foreground">{workspaceLabel}</div>
      </div>
    </div>
  );
}
