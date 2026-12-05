import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ResumeClassic from "@/components/resume/ResumeClassic";
import ResumeModern from "@/components/resume/ResumeModern";
import { withContentLocale } from "@/lib/content-locale";
import { DEFAULT_RESUME_BASICS_PRESENTATION } from "@/lib/resume-basics-presentation";
import type { Resume } from "@/types/resume";

vi.mock("@/lib/supabase", () => ({
    serverClient: null,
    unscopedServerClient: null,
}));
vi.mock("@/lib/queries", () => ({ getPortfolioItem: vi.fn(async () => null) }));

const resumeWith = (hideGpa?: boolean): Resume => ({
    education: {
        emoji: "",
        showEmoji: false,
        entries: [
            {
                institution: "Stony Brook University",
                area: "Computer Science",
                studyType: "Bachelor's Degree",
                startDate: "2018-02-01",
                endDate: "2022-08-01",
                gpa: 2.74,
                gpaMax: 4,
                hideGpa,
            },
        ],
    },
});

const props = {
    basicsPresentation: DEFAULT_RESUME_BASICS_PRESENTATION,
    sectionLayout: { order: ["education"], disabled: [] },
};

describe.each([
    ["Classic", ResumeClassic],
    ["Modern", ResumeModern],
] as const)("%s 공개 이력서의 GPA 숨김", (_theme, Renderer) => {
    it("hideGpa가 true면 GPA 데이터를 보관해도 표시하지 않는다", async () => {
        const html = await withContentLocale("en", async () =>
            renderToStaticMarkup(
                await Renderer({ ...props, resume: resumeWith(true) })
            )
        );
        expect(html).toContain("Stony Brook University");
        expect(html).not.toContain("GPA");
        expect(html).not.toContain("2.74");
    });

    it("hideGpa가 없으면 기존처럼 GPA를 표시한다", async () => {
        const html = await withContentLocale("en", async () =>
            renderToStaticMarkup(
                await Renderer({ ...props, resume: resumeWith() })
            )
        );
        expect(html).toContain("2.74");
        expect(html).toContain("4.00");
    });
});
