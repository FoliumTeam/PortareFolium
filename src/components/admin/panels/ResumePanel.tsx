"use client";
import { useUILocale } from "@/components/LocaleProvider";
import { LanguageCopyButton } from "@/components/admin/LanguageCopyButton";
import { DocumentPublicationControl } from "@/components/admin/DocumentPublicationControl";
import {
    LocalizedText,
    LocalizedElement,
    LocalizedRichText,
} from "@/components/LocalizedText";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { normalizeJobFieldValue } from "@/lib/job-field";
import {
    getResumeBootstrap as raw_getResumeBootstrap,
    saveResumeBasicsPresentation as raw_saveResumeBasicsPresentation,
    saveResumePanel as raw_saveResumePanel,
    saveResumeTheme as raw_saveResumeTheme,
} from "@/app/admin/actions/resume";
import {
    getPortfolioPanelBootstrap as raw_getPortfolioPanelBootstrap,
    reorderFeaturedPortfolioItems as raw_reorderFeaturedPortfolioItems,
    setPortfolioFeatured as raw_setPortfolioFeatured,
} from "@/app/admin/actions/portfolio";
import {
    getAboutBootstrap as raw_getAboutBootstrap,
    saveAboutIntroductions as raw_saveAboutIntroductions,
} from "@/app/admin/actions/about";
import { useAutoSave } from "@/lib/hooks/useAutoSave";
import { matchesJobField, normalizeUniqueJobFieldList } from "@/lib/job-field";
import {
    JobFieldSelector,
    JobFieldBadges,
    type JobFieldItem,
} from "@/components/admin/JobFieldSelector";
import {
    InputField,
    SectionEmojiSelector,
    TextAreaField,
} from "@/components/admin/resume/ResumeEditorFields";
import { ResumeAboutIntroductionSection } from "@/components/admin/resume/ResumeAboutIntroductionSection";
import { ResumeBasicsSection } from "@/components/admin/resume/ResumeBasicsSection";
import { ResumeBasicsPresentationSection } from "@/components/admin/resume/ResumeBasicsPresentationSection";
import { ResumeAwardImageField } from "@/components/admin/resume/ResumeAwardImageField";
import ResumeTrainingEditor from "@/components/admin/resume/ResumeTrainingEditor";
import { ResumeSectionNavigation } from "@/components/admin/resume/ResumeSectionNavigation";
import { GripVertical, Trash2 } from "lucide-react";
import SkillsAdminSection from "@/components/admin/skills/SkillsAdminSection";
import ResumeLayoutEditor from "@/components/admin/panels/ResumeLayoutEditor";
import {
    getLanguageCountryCode,
    getLanguageFlagSrc,
} from "@/components/resume/LanguagesSection";
import {
    DEFAULT_RESUME_LAYOUT,
    normalizeLayout,
    type ResumeSectionLayout,
} from "@/lib/resume-layout";
import { useUnsavedWarning } from "@/lib/hooks/useUnsavedWarning";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { uploadImage } from "@/lib/image-upload";
import type {
    Resume,
    ResumeWork,
    ResumeProject,
    ResumeProjectSection,
    ResumeEducation,
    ResumeAward,
    ResumeSkillKeyword,
    ResumeLanguage,
    ResumeCareerPhase,
    ResumeBasicsPresentationConfig,
} from "@/types/resume";
import {
    normalizeResumeBasicsPresentationConfig,
    removeResumeBasicsPresentationOverride,
} from "@/lib/resume-basics-presentation";
import type { PortfolioAdminItem } from "@/lib/portfolio-admin";
import type { AboutData } from "@/types/about";

// string[] 하위 호환: 로드된 keyword가 string이면 객체로 정규화
function normalizeKeywords(keywords: unknown[]): ResumeSkillKeyword[] {
    return keywords.map((kw) =>
        typeof kw === "string" ? { name: kw } : (kw as ResumeSkillKeyword)
    );
}

function normalizeSkills(resume: Resume): Resume {
    if (!resume.skills) return resume;
    return {
        ...resume,
        skills: {
            ...resume.skills,
            entries: resume.skills.entries.map((s) => {
                const legacy = s as unknown as Record<string, unknown>;
                const catJobField = legacy["jobField"] as
                    | string
                    | string[]
                    | undefined;
                const catLevel = legacy["level"] as string | undefined;
                const normalized = normalizeKeywords(
                    s.keywords ? (s.keywords as unknown[]) : []
                );
                const migrated = normalized.map((kw) => ({
                    ...kw,
                    jobField: kw.jobField ?? catJobField,
                    level: (kw as { level?: string }).level ?? catLevel,
                }));
                const {
                    jobField: _jf,
                    level: _lv,
                    ...rest
                } = legacy as Record<string, unknown>;
                return { ...rest, keywords: migrated };
            }),
        },
    };
}
import { Switch } from "@/components/ui/switch";
import { bindContentAction } from "@/lib/admin-content-state";
const getResumeBootstrap = bindContentAction(raw_getResumeBootstrap);
const saveResumeBasicsPresentation = bindContentAction(
    raw_saveResumeBasicsPresentation
);
const saveResumePanel = bindContentAction(raw_saveResumePanel);
const saveResumeTheme = bindContentAction(raw_saveResumeTheme);
const getPortfolioPanelBootstrap = bindContentAction(
    raw_getPortfolioPanelBootstrap
);
const reorderFeaturedPortfolioItems = bindContentAction(
    raw_reorderFeaturedPortfolioItems
);
const setPortfolioFeatured = bindContentAction(raw_setPortfolioFeatured);
const getAboutBootstrap = bindContentAction(raw_getAboutBootstrap);
const saveAboutIntroductions = bindContentAction(raw_saveAboutIntroductions);

type ResumeLayout = "classic" | "modern";

// 타임스탬프 포맷 (시:분:초)
function fmtTime(d: Date, locale: string): string {
    return d.toLocaleTimeString(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

// 직무 분야 필터 매칭

// 배열 항목 순서 변경 (불변)
function reorderArray<T>(arr: T[], from: number, to: number): T[] {
    const result = [...arr];
    const [item] = result.splice(from, 1);
    result.splice(to, 0, item);
    return result;
}

const getPortfolioJobFieldIds = (item: PortfolioAdminItem): string[] =>
    Array.from(
        new Set(
            [item.job_field, item.data?.jobField].flatMap((jobField) =>
                normalizeUniqueJobFieldList(
                    jobField as string | string[] | null | undefined
                )
            )
        )
    );

const isPortfolioFeaturedForJobField = (
    item: PortfolioAdminItem,
    jobField: string
): boolean => {
    const featuredByJobField = item.data?.featuredByJobField as
        | Record<string, unknown>
        | undefined;
    if (
        !featuredByJobField ||
        typeof featuredByJobField !== "object" ||
        Array.isArray(featuredByJobField)
    ) {
        return item.featured;
    }
    return featuredByJobField[jobField] === true;
};

const getPortfolioFeaturedOrder = (
    item: PortfolioAdminItem,
    jobField: string
): number => {
    const featuredOrderByJobField = item.data?.featuredOrderByJobField as
        | Record<string, unknown>
        | undefined;
    if (
        featuredOrderByJobField &&
        typeof featuredOrderByJobField === "object" &&
        !Array.isArray(featuredOrderByJobField) &&
        typeof featuredOrderByJobField[jobField] === "number"
    ) {
        return featuredOrderByJobField[jobField];
    }
    return item.order_idx;
};

export default function ResumePanel() {
    const { locale } = useUILocale();
    const { confirm } = useConfirmDialog();
    const [resumeData, setResumeData] = useState<Resume | null>(null);
    const [rowId, setRowId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<{
        type: "error" | "success";
        msg: string;
    } | null>(null);
    const [savedAt, setSavedAt] = useState<Date | null>(null);
    const [isDirty, setIsDirty] = useState(false);
    const savedDataRef = useRef<string>("");
    const [resumeLayout, setResumeLayout] = useState<ResumeLayout>("modern");
    const [resumeLayoutSaving, setResumeLayoutSaving] = useState(false);
    const [resumeSectionLayout, setResumeSectionLayout] =
        useState<ResumeSectionLayout>(DEFAULT_RESUME_LAYOUT);
    const [initialSectionLayout, setInitialSectionLayout] =
        useState<ResumeSectionLayout>(DEFAULT_RESUME_LAYOUT);
    const initialSectionLayoutRef = useRef<ResumeSectionLayout>(
        DEFAULT_RESUME_LAYOUT
    );
    const [layoutEditMode, setLayoutEditMode] = useState(false);
    const [jobFields, setJobFields] = useState<JobFieldItem[]>([]);
    const [activeJobField, setActiveJobField] = useState<string>("");
    const [resumeBasicsPresentation, setResumeBasicsPresentation] =
        useState<ResumeBasicsPresentationConfig>(
            normalizeResumeBasicsPresentationConfig(undefined)
        );
    const [resumeBasicsPresentationSaving, setResumeBasicsPresentationSaving] =
        useState(false);
    const [uploadingBasicsImage, setUploadingBasicsImage] = useState(false);
    const [portfolioItems, setPortfolioItems] = useState<PortfolioAdminItem[]>(
        []
    );
    const [featuredProjectJobField, setFeaturedProjectJobField] =
        useState<string>("");
    const [featuredProjectsLoading, setFeaturedProjectsLoading] =
        useState(true);
    const [aboutData, setAboutData] = useState<AboutData | null>(null);
    const savedAboutDataRef = useRef("{}");
    const [aboutRowId, setAboutRowId] = useState<string | null>(null);
    const [aboutSaving, setAboutSaving] = useState(false);
    // 직무 분야 필터 (null = 전체)
    const [filterJobField, setFilterJobField] = useState<string | null>(null);
    const [activeEditorSection, setActiveEditorSection] = useState("basics");

    // Edit states for arrays
    const [editingWork, setEditingWork] = useState<number | null>(null);
    const [editingProject, setEditingProject] = useState<number | null>(null);
    const [editingEducation, setEditingEducation] = useState<number | null>(
        null
    );
    const [editingAward, setEditingAward] = useState<number | null>(null);
    const [editingLanguage, setEditingLanguage] = useState<number | null>(null);
    const [editingCareerPhase, setEditingCareerPhase] = useState<number | null>(
        null
    );
    const [editingCareerPhaseKeywords, setEditingCareerPhaseKeywords] =
        useState<string>("");
    const [backupData, setBackupData] = useState<Resume | null>(null);
    const editorScrollRef = useRef<HTMLDivElement>(null);
    // 드래그 소스 추적 (type: 'work' | 'project', idx: 원래 인덱스)
    const dragSrcRef = useRef<{ type: string; idx: number } | null>(null);
    const featuredProjectDragIndexRef = useRef<number | null>(null);

    useEffect(() => {
        getResumeBootstrap().then((result) => {
            const defaultResume: Resume = {
                basics: {
                    name: "",
                    label: "",
                    image: "",
                    summary: "",
                    email: "",
                    phone: "",
                    url: "",
                },
            };
            if (result.resumeData) {
                setRowId(result.rowId);
                const raw = {
                    ...defaultResume,
                    ...(result.resumeData as Resume),
                };
                if (Array.isArray(raw.coreCompetencies)) {
                    raw.coreCompetencies = {
                        entries: raw.coreCompetencies as unknown as {
                            title: string;
                            description: string;
                        }[],
                    };
                }
                const loaded = normalizeSkills(raw);
                savedDataRef.current = JSON.stringify(loaded);
                setResumeData(loaded);
            } else {
                savedDataRef.current = JSON.stringify(defaultResume);
                setResumeData(defaultResume);
            }

            setResumeLayout(result.resumeLayout as ResumeLayout);
            setResumeSectionLayout(result.resumeSectionLayout);
            setInitialSectionLayout(result.resumeSectionLayout);
            initialSectionLayoutRef.current = result.resumeSectionLayout;
            setJobFields(result.jobFields);
            setActiveJobField(normalizeJobFieldValue(result.activeJobField));
            setResumeBasicsPresentation(result.resumeBasicsPresentation);
        });
    }, []);

    useEffect(() => {
        getAboutBootstrap().then((result) => {
            savedAboutDataRef.current = JSON.stringify(result.aboutData ?? {});
            setAboutData(result.aboutData ?? {});
            setAboutRowId(result.aboutRowId);
        });
    }, []);

    const loadFeaturedProjects = async () => {
        setFeaturedProjectsLoading(true);
        try {
            const result = await getPortfolioPanelBootstrap();
            setPortfolioItems(result.items);
            setFeaturedProjectJobField((current) => {
                if (
                    current &&
                    result.jobFields.some((field) => field.id === current)
                ) {
                    return current;
                }
                return result.jobFields[0]?.id ?? "";
            });
        } finally {
            setFeaturedProjectsLoading(false);
        }
    };

    useEffect(() => {
        void loadFeaturedProjects();
    }, []);

    // dirty 상태 감지
    useEffect(() => {
        if (!resumeData || !savedDataRef.current) return;
        setIsDirty(JSON.stringify(resumeData) !== savedDataRef.current);
    }, [resumeData]);

    // section layout dirty 상태
    const isLayoutDirty =
        JSON.stringify(resumeSectionLayout) !==
        JSON.stringify(initialSectionLayout);

    // beforeunload + route navigation 가드
    useUnsavedWarning(
        isDirty ||
            isLayoutDirty ||
            (aboutData !== null &&
                JSON.stringify(aboutData) !== savedAboutDataRef.current)
    );

    // 공개 화면의 disabled 상태와 관리자 편집 가능 여부 분리
    const sectionWrapperStyle = (key: string): React.CSSProperties => {
        if (layoutEditMode) return { display: "none" };
        return { order: resumeSectionLayout.order.indexOf(key) };
    };

    const scrollToEditorSection = (sectionKey: string) => {
        const section = document.querySelector<HTMLElement>(
            `[data-resume-section="${sectionKey}"]`
        );
        const container = editorScrollRef.current;
        if (!section || !container) return;
        const top =
            section.getBoundingClientRect().top -
            container.getBoundingClientRect().top +
            container.scrollTop;
        container.scrollTop = top;
        setActiveEditorSection(sectionKey);
    };

    useEffect(() => {
        const container = editorScrollRef.current;
        if (!container || layoutEditMode) return;

        const updateActiveSection = () => {
            const nextSection = Array.from(
                container.querySelectorAll<HTMLElement>("[data-resume-section]")
            ).reduce<{ key: string; distance: number } | null>(
                (nearest, section) => {
                    const key = section.dataset.resumeSection;
                    if (!key) return nearest;
                    const distance = Math.abs(
                        section.getBoundingClientRect().top -
                            container.getBoundingClientRect().top
                    );
                    if (!nearest || distance < nearest.distance) {
                        return { key, distance };
                    }
                    return nearest;
                },
                null
            );
            if (nextSection) setActiveEditorSection(nextSection.key);
        };

        updateActiveSection();
        container.addEventListener("scroll", updateActiveSection, {
            passive: true,
        });
        return () =>
            container.removeEventListener("scroll", updateActiveSection);
    }, [layoutEditMode]);

    // 자동 저장 (기존 row가 있을 때만)
    const autoSave = async () => {
        if (!resumeData || !rowId) return;
        try {
            const result = await saveResumePanel({
                resumeData,
                rowId,
                resumeLayout,
                resumeSectionLayout,
            });
            if (result.success) {
                savedDataRef.current = JSON.stringify(resumeData);
                setIsDirty(false);
                setSavedAt(new Date());
            }
        } catch (e) {
            console.error(
                `[ResumePanel::autoSave] ${e instanceof Error ? e.message : String(e)}`
            );
        }
    };

    useAutoSave(isDirty, rowId !== null, autoSave);

    const handleSave = async () => {
        if (!resumeData) return;
        setSaving(true);
        setStatus(null);

        try {
            const result = await saveResumePanel({
                resumeData,
                rowId,
                resumeLayout,
                resumeSectionLayout,
            });
            if (!result.success) throw new Error(result.error);
            if (result.rowId) setRowId(result.rowId);

            savedDataRef.current = JSON.stringify(resumeData);
            setIsDirty(false);
            setSavedAt(new Date());
            setInitialSectionLayout(resumeSectionLayout);
            initialSectionLayoutRef.current = resumeSectionLayout;
            setStatus({
                type: "success",
                msg: "저장됐습니다. 이력서 페이지에 즉시 반영됩니다.",
            });
        } catch (e) {
            setStatus({
                type: "error",
                msg: `저장 실패: ${e instanceof Error ? e.message : String(e)}`,
            });
        } finally {
            setSaving(false);
        }
    };

    const changeResumeLayout = async (layout: ResumeLayout) => {
        if (layout === resumeLayout || resumeLayoutSaving) return;
        const previousLayout = resumeLayout;
        setResumeLayout(layout);
        setResumeLayoutSaving(true);
        setStatus(null);
        const result = await saveResumeTheme(layout);
        setResumeLayoutSaving(false);
        if (!result.success) {
            setResumeLayout(previousLayout);
            setStatus({
                type: "error",
                msg: `레이아웃 저장 실패: ${result.error}`,
            });
            return;
        }
        setSavedAt(new Date());
        setStatus({
            type: "success",
            msg: "이력서 디자인이 저장됐습니다. 공개 이력서에 즉시 반영됩니다.",
        });
    };

    const persistResumeBasicsPresentation = async (
        next: ResumeBasicsPresentationConfig
    ) => {
        if (resumeBasicsPresentationSaving) return;
        const previous = resumeBasicsPresentation;
        const normalized = normalizeResumeBasicsPresentationConfig(next);
        setResumeBasicsPresentation(normalized);
        setResumeBasicsPresentationSaving(true);
        setStatus(null);
        const result = await saveResumeBasicsPresentation(normalized);
        setResumeBasicsPresentationSaving(false);
        if (!result.success) {
            setResumeBasicsPresentation(previous);
            setStatus({
                type: "error",
                msg: `표시 설정 저장 실패: ${result.error}`,
            });
            return;
        }
        setStatus({
            type: "success",
            msg: "표시와 preset 설정이 공개 이력서에 즉시 반영됐습니다.",
        });
    };

    const handleBasicsImageChange = async (
        event: ChangeEvent<HTMLInputElement>
    ) => {
        const file = event.target.files?.[0];
        if (!file || !resumeData) return;
        setUploadingBasicsImage(true);
        try {
            const image = await uploadImage(file, "resume/profile");
            setResumeData({
                ...resumeData,
                basics: { ...resumeData.basics, image },
            });
        } catch {
            setStatus({ type: "error", msg: "프로필 사진 업로드 실패" });
        } finally {
            setUploadingBasicsImage(false);
            event.target.value = "";
        }
    };

    const updateJobFieldHeadline = (jobField: string, headline: string) => {
        setResumeData((current) =>
            current
                ? {
                      ...current,
                      basics: {
                          ...current.basics,
                          headlineByJobField: {
                              ...current.basics?.headlineByJobField,
                              [jobField]: headline,
                          },
                      },
                  }
                : current
        );
    };

    const resetJobFieldHeadline = (jobField: string) => {
        setResumeData((current) => {
            if (!current?.basics?.headlineByJobField) return current;
            const headlineByJobField = {
                ...current.basics.headlineByJobField,
            };
            delete headlineByJobField[jobField];
            return {
                ...current,
                basics: {
                    ...current.basics,
                    headlineByJobField,
                },
            };
        });
    };

    const resetResumeBasicsOverride = async (jobField: string) => {
        const jobFieldItem = jobFields.find((item) => item.id === jobField);
        const ok = await confirm({
            title: "개인 정보 표시 설정 초기화",
            description: `${jobFieldItem?.name ?? jobField}의 독립 표시 설정과 전문 직함을 공통값으로 되돌립니다.`,
            confirmText: "공통값으로 되돌리기",
            cancelText: "취소",
            variant: "destructive",
        });
        if (!ok) return;
        resetJobFieldHeadline(jobField);
        await persistResumeBasicsPresentation(
            removeResumeBasicsPresentationOverride(
                resumeBasicsPresentation,
                jobField
            )
        );
    };

    const saveSharedIntroduction = async () => {
        if (!aboutData) return;
        setAboutSaving(true);
        setStatus(null);
        const result = await saveAboutIntroductions({
            aboutData,
            aboutRowId,
        });
        setAboutSaving(false);
        if (!result.success) {
            setStatus({ type: "error", msg: result.error });
            return;
        }
        savedAboutDataRef.current = JSON.stringify(aboutData);
        if (result.aboutRowId) setAboutRowId(result.aboutRowId);
        setStatus({
            type: "success",
            msg: "자기소개가 About과 공개 이력서에 반영됐습니다.",
        });
    };

    const toggleFeaturedPortfolioProject = async (
        item: PortfolioAdminItem,
        featured: boolean
    ) => {
        if (!featuredProjectJobField) return;
        const result = await setPortfolioFeatured(
            item.id,
            item.slug,
            featuredProjectJobField,
            featured
        );
        if (!result.success) {
            setStatus({
                type: "error",
                msg: result.error ?? "대표 프로젝트 변경 실패",
            });
            return;
        }
        setStatus({
            type: "success",
            msg: "대표 프로젝트 변경이 공개 이력서에 반영됐습니다.",
        });
        await loadFeaturedProjects();
    };

    const reorderFeaturedPortfolioProjects = async (
        from: number,
        to: number
    ) => {
        if (from === to || !featuredProjectJobField) return;
        const selected = portfolioItems
            .filter(
                (item) =>
                    item.published &&
                    getPortfolioJobFieldIds(item).includes(
                        featuredProjectJobField
                    ) &&
                    isPortfolioFeaturedForJobField(
                        item,
                        featuredProjectJobField
                    )
            )
            .sort(
                (left, right) =>
                    getPortfolioFeaturedOrder(left, featuredProjectJobField) -
                    getPortfolioFeaturedOrder(right, featuredProjectJobField)
            );
        const reordered = reorderArray(selected, from, to);
        const result = await reorderFeaturedPortfolioItems(
            reordered.map((item, index) => ({
                id: item.id,
                order_idx: index,
            })),
            featuredProjectJobField
        );
        if (!result.success) {
            setStatus({
                type: "error",
                msg: result.error ?? "대표 프로젝트 순서 변경 실패",
            });
            return;
        }
        setStatus({
            type: "success",
            msg: "대표 프로젝트 순서가 공개 이력서에 반영됐습니다.",
        });
        await loadFeaturedProjects();
    };

    if (!resumeData)
        return (
            <div className="p-4 text-(--color-muted)">
                <LocalizedText text={"Loading..."} />
            </div>
        );

    const availablePortfolioProjects = portfolioItems.filter(
        (item) =>
            item.published &&
            getPortfolioJobFieldIds(item).includes(featuredProjectJobField)
    );
    const featuredPortfolioProjects = availablePortfolioProjects
        .filter((item) =>
            isPortfolioFeaturedForJobField(item, featuredProjectJobField)
        )
        .sort(
            (left, right) =>
                getPortfolioFeaturedOrder(left, featuredProjectJobField) -
                getPortfolioFeaturedOrder(right, featuredProjectJobField)
        );
    const selectablePortfolioProjects = availablePortfolioProjects.filter(
        (item) => !isPortfolioFeaturedForJobField(item, featuredProjectJobField)
    );

    return (
        <div className="flex h-full min-h-0 flex-col overflow-hidden">
            {/* 상단 고정: 제목 + 저장 버튼 */}
            <div className="sticky top-0 z-10 shrink-0 bg-(--color-surface) pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-2xl font-bold text-(--color-foreground)">
                        <LocalizedText text={"이력서 편집"} />
                    </h2>
                    <div className="flex flex-wrap items-center gap-3">
                        {savedAt && (
                            <span className="text-sm text-green-600">
                                <LocalizedRichText
                                    text={"자동 저장 완료 {0}"}
                                    values={[fmtTime(savedAt, locale)]}
                                />
                            </span>
                        )}
                        <DocumentPublicationControl
                            kind="resume"
                            saved={rowId !== null}
                        />
                        <LanguageCopyButton
                            kind="resume"
                            sourceTitle="Resume"
                            disabled={rowId === null}
                        />
                        <button
                            onClick={async () => {
                                const saved = initialSectionLayoutRef.current;
                                const dirty =
                                    JSON.stringify(resumeSectionLayout) !==
                                    JSON.stringify(saved);
                                if (layoutEditMode && dirty) {
                                    const ok = await confirm({
                                        title: "레이아웃 편집 종료",
                                        description:
                                            "저장되지 않은 변경사항이 있습니다. 정말 종료하시겠습니까?",
                                        confirmText: "종료",
                                        cancelText: "계속 편집",
                                    });
                                    if (!ok) return;
                                    setResumeSectionLayout(saved);
                                }
                                setLayoutEditMode(!layoutEditMode);
                            }}
                            className="rounded-lg bg-(--color-accent) px-4 py-2.5 text-base font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                        >
                            {layoutEditMode ? (
                                <LocalizedText text={"레이아웃 편집 종료"} />
                            ) : (
                                <LocalizedText text={"레이아웃 편집"} />
                            )}
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={saving || (!isDirty && !isLayoutDirty)}
                            className="rounded-lg bg-green-500 px-6 py-2.5 text-base font-semibold text-white transition-colors hover:bg-green-400 disabled:opacity-50 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                        >
                            {saving ? (
                                <LocalizedText text={"저장 중..."} />
                            ) : (
                                <LocalizedText text={"변경사항 저장"} />
                            )}
                        </button>
                    </div>
                </div>
            </div>

            {!layoutEditMode ? (
                <ResumeSectionNavigation
                    activeSection={activeEditorSection}
                    activeJobField={activeJobField}
                    jobFields={jobFields}
                    layout={resumeSectionLayout}
                    onSelect={scrollToEditorSection}
                />
            ) : null}

            <div
                ref={editorScrollRef}
                className={`flex min-h-0 flex-1 flex-col gap-8 ${
                    layoutEditMode ? "overflow-hidden" : "overflow-y-auto"
                }`}
            >
                {status && (
                    <p
                        className={`rounded-lg px-3 py-2 text-base ${status.type === "error" ? "bg-red-50 text-red-500 dark:bg-red-950/30" : "bg-green-50 text-green-600 dark:bg-green-950/30"}`}
                    >
                        {<LocalizedText text={status.msg} />}
                    </p>
                )}

                {/* 레이아웃 선택 — layout edit mode에서 숨김 */}
                {!layoutEditMode && (
                    <section className="space-y-3 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <h3 className="text-xl font-bold text-(--color-foreground)">
                            <LocalizedText text={"이력서 디자인"} />
                        </h3>
                        <p className="text-sm leading-6 text-(--color-muted)">
                            <LocalizedText
                                text={
                                    "전체 이력서의 구조와 분위기를 정합니다. 선택 즉시 저장되며 공개 Resume에 반영됩니다."
                                }
                            />
                        </p>
                        <div className="tablet:grid-cols-2 grid gap-3">
                            {(
                                [
                                    {
                                        value: "modern" as const,
                                        title: "Modern",
                                        description:
                                            "단일 열 프로필 헤더와 분리 section 구조",
                                        recommended: true,
                                    },
                                    {
                                        value: "classic" as const,
                                        title: "Classic",
                                        description:
                                            "사이드바와 문서형 정보 구조",
                                        recommended: false,
                                    },
                                ] satisfies Array<{
                                    value: ResumeLayout;
                                    title: string;
                                    description: string;
                                    recommended: boolean;
                                }>
                            ).map((option) => {
                                const selected = resumeLayout === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() =>
                                            changeResumeLayout(option.value)
                                        }
                                        disabled={resumeLayoutSaving}
                                        aria-pressed={selected}
                                        className={`rounded-2xl border p-4 text-left transition-colors disabled:opacity-50 ${
                                            selected
                                                ? "border-(--color-accent) bg-(--color-accent)/8 ring-1 ring-(--color-accent)/30"
                                                : "border-(--color-border) bg-(--color-surface-subtle)/55 hover:border-(--color-accent)/50"
                                        }`}
                                    >
                                        <span
                                            className={`mb-4 flex h-20 overflow-hidden rounded-xl border p-3 ${
                                                option.value === "modern"
                                                    ? "border-(--color-accent)/25 bg-(--color-surface-subtle)"
                                                    : "border-(--color-border) bg-(--color-surface)"
                                            }`}
                                        >
                                            {option.value === "modern" ? (
                                                <span className="flex w-full flex-col gap-1.5">
                                                    <span className="flex h-5 items-center gap-2 rounded-md bg-(--color-muted)/18 px-2">
                                                        <i className="h-3 w-3 shrink-0 rounded-full bg-(--color-muted)/45" />
                                                        <span className="flex-1 space-y-1">
                                                            <i className="block h-1 w-2/5 rounded bg-(--color-foreground)/45" />
                                                            <i className="block h-1 w-3/5 rounded bg-(--color-muted)/35" />
                                                        </span>
                                                    </span>
                                                    <i className="block h-1 w-full rounded bg-(--color-border)" />
                                                    <span className="space-y-1 rounded-md border border-(--color-border) bg-(--color-surface) p-1.5">
                                                        <i className="block h-1 w-1/4 rounded bg-(--color-accent)/55" />
                                                        <i className="block h-1 w-full rounded bg-(--color-muted)/35" />
                                                    </span>
                                                    <span className="space-y-1 rounded-md border border-(--color-border) bg-(--color-surface) p-1.5">
                                                        <i className="block h-1 w-1/3 rounded bg-(--color-accent)/55" />
                                                        <i className="block h-1 w-4/5 rounded bg-(--color-muted)/35" />
                                                    </span>
                                                </span>
                                            ) : (
                                                <span className="grid w-full grid-cols-[0.42fr_1fr] gap-2">
                                                    <span className="space-y-2 rounded-md bg-(--color-muted)/20 p-2">
                                                        <i className="block h-2 w-full rounded bg-(--color-muted)/45" />
                                                        <i className="block h-1.5 w-3/4 rounded bg-(--color-muted)/35" />
                                                    </span>
                                                    <span className="space-y-2 pt-1">
                                                        <i className="block h-2 w-2/3 rounded bg-(--color-foreground)/45" />
                                                        <i className="block h-1.5 w-full rounded bg-(--color-muted)/35" />
                                                        <i className="block h-1.5 w-full rounded bg-(--color-muted)/35" />
                                                    </span>
                                                </span>
                                            )}
                                        </span>
                                        <span className="flex items-start gap-2">
                                            <span
                                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                                    selected
                                                        ? "border-(--color-accent) bg-(--color-accent)"
                                                        : "border-(--color-muted)"
                                                }`}
                                            >
                                                {selected ? (
                                                    <span className="h-1.5 w-1.5 rounded-full bg-(--color-on-accent)" />
                                                ) : null}
                                            </span>
                                            <span>
                                                <span className="block text-sm font-semibold text-(--color-foreground)">
                                                    {
                                                        <LocalizedText
                                                            text={option.title}
                                                        />
                                                    }
                                                    {option.recommended ? (
                                                        <LocalizedText
                                                            text={" · 추천"}
                                                        />
                                                    ) : (
                                                        ""
                                                    )}
                                                </span>
                                                <span className="mt-1 block text-xs leading-5 text-(--color-muted)">
                                                    {
                                                        <LocalizedText
                                                            text={
                                                                option.description
                                                            }
                                                        />
                                                    }
                                                </span>
                                            </span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                )}

                {!layoutEditMode && aboutData ? (
                    <ResumeAboutIntroductionSection
                        aboutData={aboutData}
                        jobFields={jobFields}
                        saving={aboutSaving}
                        onChange={setAboutData}
                        onSave={() => void saveSharedIntroduction()}
                    />
                ) : null}

                {!layoutEditMode ? (
                    <ResumeBasicsSection
                        basics={resumeData.basics}
                        uploadingImage={uploadingBasicsImage}
                        onImageChange={handleBasicsImageChange}
                        onChange={(basics) =>
                            setResumeData({ ...resumeData, basics })
                        }
                    />
                ) : null}

                {!layoutEditMode ? (
                    <ResumeBasicsPresentationSection
                        presentation={resumeBasicsPresentation}
                        jobFields={jobFields}
                        saving={resumeBasicsPresentationSaving}
                        onPersist={(next) =>
                            void persistResumeBasicsPresentation(next)
                        }
                        onResetOverride={(jobField) =>
                            void resetResumeBasicsOverride(jobField)
                        }
                    />
                ) : null}

                {/* 커리어 타임라인 */}
                <div
                    data-resume-section="careerPhases"
                    style={sectionWrapperStyle("careerPhases")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={
                                            resumeData.careerPhases?.emoji || ""
                                        }
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                careerPhases: {
                                                    ...(resumeData.careerPhases || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"커리어 타임라인"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-careerPhases"
                                        checked={
                                            resumeData.careerPhases
                                                ?.showEmoji === true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                careerPhases: {
                                                    ...(resumeData.careerPhases || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-careerPhases"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-bold whitespace-nowrap text-(--color-on-accent)"
                                onClick={() => {
                                    const newEntry: ResumeCareerPhase = {
                                        phase:
                                            (resumeData.careerPhases?.entries
                                                ?.length ?? 0) + 1,
                                        startDate: "",
                                        endDate: "",
                                        name: "",
                                        description: "",
                                        keywords: [],
                                        jobField: activeJobField || undefined,
                                    };
                                    const updated = {
                                        ...resumeData,
                                        careerPhases: {
                                            emoji:
                                                resumeData.careerPhases
                                                    ?.emoji ?? "",
                                            showEmoji:
                                                resumeData.careerPhases
                                                    ?.showEmoji ?? false,
                                            entries: [
                                                ...(resumeData.careerPhases
                                                    ?.entries ?? []),
                                                newEntry,
                                            ],
                                        },
                                    };
                                    setResumeData(updated);
                                    const newIdx =
                                        resumeData.careerPhases?.entries
                                            ?.length ?? 0;
                                    setEditingCareerPhase(newIdx);
                                    setEditingCareerPhaseKeywords("");
                                }}
                            >
                                <LocalizedText text={"+ Phase 추가"} />
                            </button>
                        </div>
                        {(resumeData.careerPhases?.entries ?? []).length ===
                        0 ? (
                            <p className="text-sm text-(--color-muted)">
                                <LocalizedText
                                    text={"아직 추가된 Phase가 없습니다."}
                                />
                            </p>
                        ) : null}
                        {(resumeData.careerPhases?.entries ?? []).map(
                            (cp, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-lg border border-(--color-border) bg-(--color-surface-subtle) p-4"
                                >
                                    {editingCareerPhase === idx ? (
                                        <div className="space-y-3">
                                            <div className="flex gap-3">
                                                <div className="w-24 flex-shrink-0">
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="Phase 번호"
                                                        value={String(
                                                            cp.phase ?? ""
                                                        )}
                                                        onChange={(v) => {
                                                            const entries = [
                                                                ...(resumeData
                                                                    .careerPhases
                                                                    ?.entries ??
                                                                    []),
                                                            ];
                                                            entries[idx] = {
                                                                ...entries[idx],
                                                                phase:
                                                                    Number(v) ||
                                                                    undefined,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                careerPhases: {
                                                                    ...resumeData.careerPhases!,
                                                                    entries,
                                                                },
                                                            });
                                                        }}
                                                        placeholder="1"
                                                    />
                                                </div>
                                                <div className="flex-1">
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                            "placeholder",
                                                        ]}
                                                        label="이름"
                                                        value={cp.name ?? ""}
                                                        onChange={(v) => {
                                                            const entries = [
                                                                ...(resumeData
                                                                    .careerPhases
                                                                    ?.entries ??
                                                                    []),
                                                            ];
                                                            entries[idx] = {
                                                                ...entries[idx],
                                                                name: v,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                careerPhases: {
                                                                    ...resumeData.careerPhases!,
                                                                    entries,
                                                                },
                                                            });
                                                        }}
                                                        placeholder="웹 개발 경력"
                                                    />
                                                </div>
                                            </div>
                                            <div className="flex gap-3">
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="시작일 (YYYY-MM)"
                                                    value={cp.startDate ?? ""}
                                                    onChange={(v) => {
                                                        const entries = [
                                                            ...(resumeData
                                                                .careerPhases
                                                                ?.entries ??
                                                                []),
                                                        ];
                                                        entries[idx] = {
                                                            ...entries[idx],
                                                            startDate: v,
                                                        };
                                                        setResumeData({
                                                            ...resumeData,
                                                            careerPhases: {
                                                                ...resumeData.careerPhases!,
                                                                entries,
                                                            },
                                                        });
                                                    }}
                                                    placeholder="2022-06"
                                                />
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="종료일 (YYYY-MM)"
                                                    value={cp.endDate ?? ""}
                                                    onChange={(v) => {
                                                        const entries = [
                                                            ...(resumeData
                                                                .careerPhases
                                                                ?.entries ??
                                                                []),
                                                        ];
                                                        entries[idx] = {
                                                            ...entries[idx],
                                                            endDate: v,
                                                        };
                                                        setResumeData({
                                                            ...resumeData,
                                                            careerPhases: {
                                                                ...resumeData.careerPhases!,
                                                                entries,
                                                            },
                                                        });
                                                    }}
                                                    placeholder="2025-05"
                                                />
                                            </div>
                                            <LocalizedElement
                                                as={TextAreaField}
                                                translatedProps={[
                                                    "label",
                                                    "placeholder",
                                                ]}
                                                label="설명"
                                                value={cp.description ?? ""}
                                                onChange={(v) => {
                                                    const entries = [
                                                        ...(resumeData
                                                            .careerPhases
                                                            ?.entries ?? []),
                                                    ];
                                                    entries[idx] = {
                                                        ...entries[idx],
                                                        description: v,
                                                    };
                                                    setResumeData({
                                                        ...resumeData,
                                                        careerPhases: {
                                                            ...resumeData.careerPhases!,
                                                            entries,
                                                        },
                                                    });
                                                }}
                                                placeholder="줄바꿈으로 구분된 주요 내용"
                                                rows={3}
                                            />
                                            <LocalizedElement
                                                as={InputField}
                                                translatedProps={[
                                                    "label",
                                                    "placeholder",
                                                ]}
                                                label="키워드 (쉼표로 구분)"
                                                value={
                                                    editingCareerPhaseKeywords
                                                }
                                                onChange={(v) =>
                                                    setEditingCareerPhaseKeywords(
                                                        v
                                                    )
                                                }
                                                placeholder="React, TypeScript, FastAPI"
                                            />
                                            <JobFieldSelector
                                                value={cp.jobField}
                                                fields={jobFields}
                                                onChange={(v) => {
                                                    const entries = [
                                                        ...(resumeData
                                                            .careerPhases
                                                            ?.entries ?? []),
                                                    ];
                                                    entries[idx] = {
                                                        ...entries[idx],
                                                        jobField: v,
                                                    };
                                                    setResumeData({
                                                        ...resumeData,
                                                        careerPhases: {
                                                            ...resumeData.careerPhases!,
                                                            entries,
                                                        },
                                                    });
                                                }}
                                            />
                                            <div className="flex gap-2 pt-1">
                                                <button
                                                    className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-bold text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                    onClick={() => {
                                                        const keywords =
                                                            editingCareerPhaseKeywords
                                                                .split(",")
                                                                .map((k) =>
                                                                    k.trim()
                                                                )
                                                                .filter(
                                                                    Boolean
                                                                );
                                                        const entries = [
                                                            ...(resumeData
                                                                .careerPhases
                                                                ?.entries ??
                                                                []),
                                                        ];
                                                        entries[idx] = {
                                                            ...entries[idx],
                                                            keywords,
                                                        };
                                                        setResumeData({
                                                            ...resumeData,
                                                            careerPhases: {
                                                                ...resumeData.careerPhases!,
                                                                entries,
                                                            },
                                                        });
                                                        setEditingCareerPhase(
                                                            null
                                                        );
                                                    }}
                                                >
                                                    <LocalizedText
                                                        text={"저장"}
                                                    />
                                                </button>
                                                <button
                                                    className="rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-1.5 text-sm font-bold text-(--color-muted)"
                                                    onClick={() =>
                                                        setEditingCareerPhase(
                                                            null
                                                        )
                                                    }
                                                >
                                                    <LocalizedText
                                                        text={"취소"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold tracking-widest text-(--color-muted) uppercase">
                                                    <LocalizedRichText
                                                        text={"PHASE {0}"}
                                                        values={[cp.phase]}
                                                    />
                                                </p>
                                                <p className="font-semibold text-(--color-foreground)">
                                                    {cp.name || (
                                                        <LocalizedText
                                                            text={"(이름 없음)"}
                                                        />
                                                    )}
                                                </p>
                                                {cp.startDate || cp.endDate ? (
                                                    <p className="text-xs text-(--color-muted)">
                                                        {cp.startDate} ~{" "}
                                                        {cp.endDate || (
                                                            <LocalizedText
                                                                text={"진행 중"}
                                                            />
                                                        )}
                                                    </p>
                                                ) : null}
                                                {cp.description ? (
                                                    <p className="mt-1 text-sm whitespace-pre-line text-(--color-foreground)">
                                                        {cp.description}
                                                    </p>
                                                ) : null}
                                                {cp.keywords &&
                                                cp.keywords.length > 0 ? (
                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                        {cp.keywords.map(
                                                            (kw, kIdx) => (
                                                                <span
                                                                    key={kIdx}
                                                                    className="rounded bg-(--color-border) px-1.5 py-0.5 text-xs text-(--color-muted)"
                                                                >
                                                                    {kw}
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                ) : null}
                                            </div>
                                            <div className="flex shrink-0 gap-2">
                                                <button
                                                    className="rounded-lg bg-(--color-accent) px-3 py-1 text-sm font-bold whitespace-nowrap text-(--color-on-accent)"
                                                    onClick={() => {
                                                        setEditingCareerPhase(
                                                            idx
                                                        );
                                                        setEditingCareerPhaseKeywords(
                                                            (
                                                                cp.keywords ??
                                                                []
                                                            ).join(", ")
                                                        );
                                                    }}
                                                >
                                                    <LocalizedText
                                                        text={"편집"}
                                                    />
                                                </button>
                                                <button
                                                    className="rounded-lg bg-red-500 px-3 py-1 text-sm font-bold whitespace-nowrap text-white"
                                                    onClick={() => {
                                                        const entries = (
                                                            resumeData
                                                                .careerPhases
                                                                ?.entries ?? []
                                                        ).filter(
                                                            (_, i) => i !== idx
                                                        );
                                                        setResumeData({
                                                            ...resumeData,
                                                            careerPhases: {
                                                                ...resumeData.careerPhases!,
                                                                entries,
                                                            },
                                                        });
                                                    }}
                                                >
                                                    <LocalizedText
                                                        text={"삭제"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        )}
                    </section>
                </div>

                {/* 핵심역량 (이력서와 함께 저장) */}
                <div
                    data-resume-section="coreCompetencies"
                    style={sectionWrapperStyle("coreCompetencies")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={
                                            resumeData?.coreCompetencies
                                                ?.emoji || ""
                                        }
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                coreCompetencies: {
                                                    ...(resumeData.coreCompetencies || {
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"핵심 역량"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-coreCompetencies"
                                        checked={
                                            resumeData?.coreCompetencies
                                                ?.showEmoji === true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                coreCompetencies: {
                                                    ...(resumeData.coreCompetencies || {
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-coreCompetencies"
                                        className="text-xs text-(--color-muted)"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <span className="text-sm text-(--color-muted)">
                                {
                                    (
                                        resumeData?.coreCompetencies?.entries ??
                                        []
                                    ).length
                                }{" "}
                                / 8
                            </span>
                        </div>
                        <p className="text-sm text-(--color-muted)">
                            <LocalizedText
                                text={
                                    "직무별 이력서에 맞춰 노출됩니다. 최근 경험의 범위와 확인 가능한 결과를 짧게 작성하세요."
                                }
                            />
                        </p>
                        {(resumeData?.coreCompetencies?.entries ?? []).map(
                            (comp, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-lg border border-(--color-border) bg-(--color-surface-subtle) p-4"
                                >
                                    <div className="mb-2 flex items-center justify-between">
                                        <span className="text-sm font-bold text-(--color-accent)">
                                            <LocalizedRichText
                                                text={"역량 {0}"}
                                                values={[idx + 1]}
                                            />
                                        </span>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const ok = await confirm({
                                                    title: "역량 삭제",
                                                    description: `역량 ${idx + 1}을 삭제하시겠습니까?`,
                                                    confirmText: "삭제",
                                                    cancelText: "취소",
                                                    variant: "destructive",
                                                });
                                                if (!ok) return;
                                                setResumeData((prev) =>
                                                    prev
                                                        ? {
                                                              ...prev,
                                                              coreCompetencies:
                                                                  {
                                                                      ...prev.coreCompetencies,
                                                                      entries: (
                                                                          prev
                                                                              .coreCompetencies
                                                                              ?.entries ??
                                                                          []
                                                                      ).filter(
                                                                          (
                                                                              _,
                                                                              i
                                                                          ) =>
                                                                              i !==
                                                                              idx
                                                                      ),
                                                                  },
                                                          }
                                                        : prev
                                                );
                                            }}
                                            className="shrink-0 cursor-pointer rounded-lg bg-red-600 p-1.5 text-white"
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                    <div className="flex flex-col gap-3">
                                        <div>
                                            <label className="mb-1 block text-xs font-medium text-(--color-muted)">
                                                <LocalizedText text={"제목"} />
                                            </label>
                                            <LocalizedElement
                                                as="input"
                                                translatedProps={[
                                                    "placeholder",
                                                ]}
                                                value={comp.title}
                                                onChange={(e) =>
                                                    setResumeData((prev) =>
                                                        prev
                                                            ? {
                                                                  ...prev,
                                                                  coreCompetencies:
                                                                      {
                                                                          ...prev.coreCompetencies,
                                                                          entries:
                                                                              (
                                                                                  prev
                                                                                      .coreCompetencies
                                                                                      ?.entries ??
                                                                                  []
                                                                              ).map(
                                                                                  (
                                                                                      c,
                                                                                      i
                                                                                  ) =>
                                                                                      i ===
                                                                                      idx
                                                                                          ? {
                                                                                                ...c,
                                                                                                title: e
                                                                                                    .target
                                                                                                    .value,
                                                                                            }
                                                                                          : c
                                                                              ),
                                                                      },
                                                              }
                                                            : prev
                                                    )
                                                }
                                                placeholder="제목"
                                                className="w-full rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                            />
                                        </div>
                                        <div>
                                            <div className="mb-1 flex items-center justify-between gap-3">
                                                <label className="block text-xs font-medium text-(--color-muted)">
                                                    <LocalizedText
                                                        text={"설명"}
                                                    />
                                                </label>
                                                <button
                                                    type="button"
                                                    aria-pressed={
                                                        comp.markdown !== false
                                                    }
                                                    onClick={() =>
                                                        setResumeData((prev) =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      coreCompetencies:
                                                                          {
                                                                              ...prev.coreCompetencies,
                                                                              entries:
                                                                                  (
                                                                                      prev
                                                                                          .coreCompetencies
                                                                                          ?.entries ??
                                                                                      []
                                                                                  ).map(
                                                                                      (
                                                                                          c,
                                                                                          i
                                                                                      ) =>
                                                                                          i ===
                                                                                          idx
                                                                                              ? {
                                                                                                    ...c,
                                                                                                    markdown:
                                                                                                        c.markdown ===
                                                                                                        false,
                                                                                                }
                                                                                              : c
                                                                                  ),
                                                                          },
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                    className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                                                        comp.markdown !== false
                                                            ? "bg-(--color-accent) text-(--color-on-accent)"
                                                            : "border border-(--color-border) text-(--color-muted)"
                                                    }`}
                                                >
                                                    <LocalizedText
                                                        text={"Markdown"}
                                                    />
                                                </button>
                                            </div>
                                            <LocalizedElement
                                                as="textarea"
                                                messageProps={{
                                                    placeholder:
                                                        comp.markdown !== false
                                                            ? {
                                                                  text: "**핵심 결과**를 먼저 쓰고, 빈 줄로 근거를 나누어 작성",
                                                              }
                                                            : {
                                                                  text: "핵심 역량 설명",
                                                              },
                                                }}
                                                value={comp.description}
                                                onChange={(e) =>
                                                    setResumeData((prev) =>
                                                        prev
                                                            ? {
                                                                  ...prev,
                                                                  coreCompetencies:
                                                                      {
                                                                          ...prev.coreCompetencies,
                                                                          entries:
                                                                              (
                                                                                  prev
                                                                                      .coreCompetencies
                                                                                      ?.entries ??
                                                                                  []
                                                                              ).map(
                                                                                  (
                                                                                      c,
                                                                                      i
                                                                                  ) =>
                                                                                      i ===
                                                                                      idx
                                                                                          ? {
                                                                                                ...c,
                                                                                                description:
                                                                                                    e
                                                                                                        .target
                                                                                                        .value,
                                                                                            }
                                                                                          : c
                                                                              ),
                                                                      },
                                                              }
                                                            : prev
                                                    )
                                                }
                                                placeholder={
                                                    comp.markdown !== false
                                                        ? "**핵심 결과**를 먼저 쓰고, 빈 줄로 근거를 나누어 작성"
                                                        : "핵심 역량 설명"
                                                }
                                                rows={3}
                                                className="w-full resize-y rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm leading-relaxed text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                            />
                                        </div>
                                        <JobFieldSelector
                                            value={comp.jobField}
                                            fields={jobFields}
                                            onChange={(v) =>
                                                setResumeData((prev) =>
                                                    prev
                                                        ? {
                                                              ...prev,
                                                              coreCompetencies:
                                                                  {
                                                                      ...prev.coreCompetencies,
                                                                      entries: (
                                                                          prev
                                                                              .coreCompetencies
                                                                              ?.entries ??
                                                                          []
                                                                      ).map(
                                                                          (
                                                                              c,
                                                                              i
                                                                          ) =>
                                                                              i ===
                                                                              idx
                                                                                  ? {
                                                                                        ...c,
                                                                                        jobField:
                                                                                            v,
                                                                                    }
                                                                                  : c
                                                                      ),
                                                                  },
                                                          }
                                                        : prev
                                                )
                                            }
                                        />
                                    </div>
                                </div>
                            )
                        )}
                        {(resumeData?.coreCompetencies?.entries ?? []).length <
                            8 && (
                            <button
                                type="button"
                                onClick={() =>
                                    setResumeData((prev) =>
                                        prev
                                            ? {
                                                  ...prev,
                                                  coreCompetencies: {
                                                      ...prev.coreCompetencies,
                                                      entries: [
                                                          ...(prev
                                                              .coreCompetencies
                                                              ?.entries ?? []),
                                                          {
                                                              title: "",
                                                              description: "",
                                                              markdown: true,
                                                              jobField:
                                                                  activeJobField ||
                                                                  undefined,
                                                          },
                                                      ],
                                                  },
                                              }
                                            : prev
                                    )
                                }
                                className="rounded-lg bg-(--color-accent) px-4 py-2 text-sm font-medium whitespace-nowrap text-(--color-on-accent)"
                            >
                                <LocalizedText text={"추가"} />
                            </button>
                        )}
                    </section>
                </div>

                {/* 경력 (Work Experience) */}
                <div
                    data-resume-section="work"
                    style={sectionWrapperStyle("work")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={resumeData.work?.emoji || ""}
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                work: {
                                                    ...(resumeData.work || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"경력 (Work)"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-work"
                                        checked={
                                            resumeData.work?.showEmoji === true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                work: {
                                                    ...(resumeData.work || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-work"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setBackupData(resumeData);
                                    const newWork: ResumeWork = {
                                        name: "",
                                        position: "",
                                        startDate: "",
                                        jobField: activeJobField || undefined,
                                    };
                                    setResumeData({
                                        ...resumeData,
                                        work: {
                                            ...(resumeData.work || {
                                                showEmoji: false,
                                                emoji: "✔️",
                                                entries: [],
                                            }),
                                            entries: [
                                                newWork,
                                                ...(resumeData.work?.entries ||
                                                    []),
                                            ],
                                        },
                                    });
                                    setEditingWork(0);
                                }}
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                            >
                                <LocalizedText text={"+ 경력 추가"} />
                            </button>
                        </div>

                        {/* 직무 분야 필터 */}
                        {jobFields.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                <button
                                    onClick={() => setFilterJobField(null)}
                                    className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${filterJobField === null ? "bg-(--color-accent) text-(--color-on-accent)" : "border border-(--color-border) text-(--color-muted) hover:text-(--color-foreground)"}`}
                                >
                                    <LocalizedText text={"전체"} />
                                </button>
                                {jobFields.map((jf) => (
                                    <button
                                        key={jf.id}
                                        onClick={() =>
                                            setFilterJobField(
                                                filterJobField === jf.id
                                                    ? null
                                                    : jf.id
                                            )
                                        }
                                        className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${filterJobField === jf.id ? "bg-(--color-accent) text-(--color-on-accent)" : "border border-(--color-border) text-(--color-muted) hover:text-(--color-foreground)"}`}
                                    >
                                        {jf.emoji ? `${jf.emoji} ` : ""}
                                        {jf.name}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="space-y-4">
                            {resumeData.work?.entries.map((work, idx) => {
                                if (
                                    filterJobField &&
                                    !matchesJobField(
                                        work.jobField,
                                        filterJobField
                                    )
                                )
                                    return null;
                                return (
                                    <div
                                        key={idx}
                                        draggable={editingWork !== idx}
                                        onDragStart={() => {
                                            dragSrcRef.current = {
                                                type: "work",
                                                idx,
                                            };
                                        }}
                                        onDragOver={(e) => e.preventDefault()}
                                        onDrop={() => {
                                            if (
                                                dragSrcRef.current?.type !==
                                                    "work" ||
                                                dragSrcRef.current.idx === idx
                                            )
                                                return;
                                            setResumeData({
                                                ...resumeData,
                                                work: {
                                                    ...resumeData.work!,
                                                    entries: reorderArray(
                                                        resumeData.work!
                                                            .entries,
                                                        dragSrcRef.current.idx,
                                                        idx
                                                    ),
                                                },
                                            });
                                            dragSrcRef.current = null;
                                        }}
                                        className="rounded-lg border border-(--color-border) bg-transparent p-4"
                                    >
                                        {editingWork === idx ? (
                                            <div className="space-y-4">
                                                <div className="tablet:grid-cols-2 grid grid-cols-1 gap-4">
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="회사명"
                                                        value={work.name || ""}
                                                        onChange={(v) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[idx].name = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="직책"
                                                        value={
                                                            work.position || ""
                                                        }
                                                        onChange={(v) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[idx].position = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="고용 형태"
                                                        value={
                                                            work.employmentType ||
                                                            ""
                                                        }
                                                        onChange={(v) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[
                                                                idx
                                                            ].employmentType =
                                                                v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="근무 지역"
                                                        value={
                                                            work.location || ""
                                                        }
                                                        onChange={(v) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[idx].location = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <div className="flex flex-col space-y-1">
                                                        <label className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={"시작일"}
                                                            />
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={
                                                                work.startDate ||
                                                                ""
                                                            }
                                                            onChange={(e) => {
                                                                const w = [
                                                                    ...resumeData
                                                                        .work!
                                                                        .entries,
                                                                ];
                                                                w[idx] = {
                                                                    ...w[idx],
                                                                    startDate:
                                                                        e.target
                                                                            .value,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    work: {
                                                                        ...(resumeData.work || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            w,
                                                                    },
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                        />
                                                    </div>
                                                    <div className="flex flex-col space-y-1">
                                                        <label className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={
                                                                    "종료일 (비워두면 '현재')"
                                                                }
                                                            />
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={
                                                                work.endDate ||
                                                                ""
                                                            }
                                                            onChange={(e) => {
                                                                const w = [
                                                                    ...resumeData
                                                                        .work!
                                                                        .entries,
                                                                ];
                                                                w[idx] = {
                                                                    ...w[idx],
                                                                    endDate:
                                                                        e.target
                                                                            .value,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    work: {
                                                                        ...(resumeData.work || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            w,
                                                                    },
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                        />
                                                    </div>
                                                </div>
                                                <label className="flex cursor-pointer items-center gap-2 text-sm text-(--color-muted)">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            work.hideDays ||
                                                            false
                                                        }
                                                        onChange={(e) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[idx] = {
                                                                ...w[idx],
                                                                hideDays:
                                                                    e.target
                                                                        .checked,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                        className="accent-(--color-accent)"
                                                    />
                                                    <LocalizedText
                                                        text={
                                                            "날짜에서 일(Day) 숨기기"
                                                        }
                                                    />
                                                </label>
                                                <label className="flex cursor-pointer items-center gap-2 text-sm text-(--color-muted)">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            work.markdown ||
                                                            false
                                                        }
                                                        onChange={(e) => {
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w[idx] = {
                                                                ...w[idx],
                                                                markdown:
                                                                    e.target
                                                                        .checked,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                        className="accent-(--color-accent)"
                                                    />
                                                    <LocalizedText
                                                        text={
                                                            "요약/성과를 마크다운으로 렌더링"
                                                        }
                                                    />
                                                </label>
                                                <LocalizedElement
                                                    as={TextAreaField}
                                                    translatedProps={["label"]}
                                                    label="요약 (Summary)"
                                                    value={work.summary || ""}
                                                    onChange={(v) => {
                                                        const w = [
                                                            ...(resumeData.work
                                                                ?.entries ||
                                                                []),
                                                        ];
                                                        w[idx].summary = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            work: {
                                                                ...(resumeData.work || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: w,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <LocalizedElement
                                                    as={TextAreaField}
                                                    translatedProps={["label"]}
                                                    label="주요 성과 (Highlights, 엔터로 구분)"
                                                    value={
                                                        work.highlights?.join(
                                                            "\n"
                                                        ) || ""
                                                    }
                                                    onChange={(v) => {
                                                        const w = [
                                                            ...(resumeData.work
                                                                ?.entries ||
                                                                []),
                                                        ];
                                                        w[idx].highlights =
                                                            v.split("\n");
                                                        setResumeData({
                                                            ...resumeData,
                                                            work: {
                                                                ...(resumeData.work || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: w,
                                                            },
                                                        });
                                                    }}
                                                    rows={4}
                                                />
                                                <JobFieldSelector
                                                    value={work.jobField}
                                                    fields={jobFields}
                                                    onChange={(v) => {
                                                        const w = [
                                                            ...(resumeData.work
                                                                ?.entries ||
                                                                []),
                                                        ];
                                                        w[idx].jobField = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            work: {
                                                                ...(resumeData.work || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: w,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <div className="flex justify-end gap-2 pt-2">
                                                    <button
                                                        onClick={() => {
                                                            if (backupData)
                                                                setResumeData(
                                                                    backupData
                                                                );
                                                            setEditingWork(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg border border-(--color-border) px-4 py-1.5 text-sm font-medium text-(--color-muted) hover:text-(--color-foreground)"
                                                    >
                                                        <LocalizedText
                                                            text={"취소"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(null);
                                                            setEditingWork(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                    >
                                                        <LocalizedText
                                                            text={"완료"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex items-start gap-2">
                                                <LocalizedElement
                                                    as="span"
                                                    translatedProps={["title"]}
                                                    className="mt-1 cursor-grab text-lg text-(--color-muted) select-none"
                                                    title="드래그로 순서 변경"
                                                >
                                                    ⠿
                                                </LocalizedElement>
                                                <div className="mr-12 flex-1">
                                                    <h4 className="font-semibold text-(--color-foreground)">
                                                        {work.position} @{" "}
                                                        {work.name}
                                                    </h4>
                                                    <p className="text-sm text-(--color-muted)">
                                                        {work.startDate} ~{" "}
                                                        {work.endDate || (
                                                            <LocalizedText
                                                                text={"현재"}
                                                            />
                                                        )}
                                                    </p>
                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                        <JobFieldBadges
                                                            value={
                                                                work.jobField
                                                            }
                                                            fields={jobFields}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="flex gap-2">
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(
                                                                resumeData
                                                            );
                                                            setEditingWork(idx);
                                                        }}
                                                        className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"수정"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            // 항목을 복사해 맨 앞에 추가 후 편집 모드 진입
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            const copy = {
                                                                ...w[idx],
                                                                jobField:
                                                                    activeJobField ||
                                                                    undefined,
                                                            };
                                                            w.unshift(copy);
                                                            setBackupData(
                                                                resumeData
                                                            );
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                            setEditingWork(0);
                                                        }}
                                                        className="rounded-lg border border-(--color-border) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-muted) transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"복사"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={async () => {
                                                            const ok =
                                                                await confirm({
                                                                    title: "경력 삭제",
                                                                    description:
                                                                        "삭제하시겠습니까?",
                                                                    confirmText:
                                                                        "삭제",
                                                                    cancelText:
                                                                        "취소",
                                                                    variant:
                                                                        "destructive",
                                                                });
                                                            if (!ok) return;
                                                            const w = [
                                                                ...resumeData
                                                                    .work!
                                                                    .entries,
                                                            ];
                                                            w.splice(idx, 1);
                                                            setResumeData({
                                                                ...resumeData,
                                                                work: {
                                                                    ...(resumeData.work || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: w,
                                                                },
                                                            });
                                                        }}
                                                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"삭제"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                </div>

                {/* 대표 프로젝트 / 프로젝트 (Projects) */}
                <div
                    data-resume-section="projects"
                    style={sectionWrapperStyle("projects")}
                >
                    <section className="space-y-5 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="space-y-2">
                            <h3 className="text-xl font-bold text-(--color-foreground)">
                                <LocalizedText text={"대표 프로젝트"} />
                            </h3>
                            <p className="text-sm leading-relaxed text-(--color-muted)">
                                <LocalizedText
                                    text={
                                        "Portfolio의 Published 프로젝트를 직무 분야별로 최대 5건까지 선택합니다. 이 목록과 순서가 공개 이력서에 그대로 표시됩니다."
                                    }
                                />
                            </p>
                        </div>

                        <LocalizedElement
                            as="div"
                            translatedProps={["aria-label"]}
                            className="flex flex-wrap gap-2"
                            aria-label="대표 프로젝트 직무 분야"
                        >
                            {jobFields.map((jobField) => {
                                const selected =
                                    featuredProjectJobField === jobField.id;
                                return (
                                    <button
                                        key={jobField.id}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() =>
                                            setFeaturedProjectJobField(
                                                jobField.id
                                            )
                                        }
                                        className={`rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                                            selected
                                                ? "bg-(--color-accent) text-(--color-on-accent)"
                                                : "border border-(--color-border) text-(--color-muted) hover:border-(--color-accent)/50 hover:text-(--color-foreground)"
                                        }`}
                                    >
                                        {jobField.emoji
                                            ? `${jobField.emoji} `
                                            : ""}
                                        {jobField.name}
                                    </button>
                                );
                            })}
                        </LocalizedElement>

                        {featuredProjectsLoading ? (
                            <p className="text-sm text-(--color-muted)">
                                <LocalizedText
                                    text={"Portfolio 프로젝트를 불러오는 중..."}
                                />
                            </p>
                        ) : !featuredProjectJobField ? (
                            <p className="rounded-lg border border-dashed border-(--color-border) px-4 py-6 text-sm text-(--color-muted)">
                                <LocalizedText
                                    text={
                                        "대표 프로젝트를 관리할 직무 분야가 없습니다. Admin Config에서 직무 분야를 먼저 추가하세요."
                                    }
                                />
                            </p>
                        ) : (
                            <div className="space-y-5">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <h4 className="font-semibold text-(--color-foreground)">
                                            <LocalizedText
                                                text={"선택된 대표 프로젝트"}
                                            />
                                        </h4>
                                        <p className="mt-1 text-sm text-(--color-muted)">
                                            <LocalizedRichText
                                                text={
                                                    "{0}/5 · 왼쪽 번호가 공개 이력서 표시 순서입니다."
                                                }
                                                values={[
                                                    featuredPortfolioProjects.length,
                                                ]}
                                            />
                                        </p>
                                    </div>
                                </div>

                                {featuredPortfolioProjects.length > 0 ? (
                                    <div className="space-y-2">
                                        {featuredPortfolioProjects.map(
                                            (project, index) => (
                                                <div
                                                    key={project.id}
                                                    draggable
                                                    onDragStart={() => {
                                                        featuredProjectDragIndexRef.current =
                                                            index;
                                                    }}
                                                    onDragOver={(event) =>
                                                        event.preventDefault()
                                                    }
                                                    onDrop={() => {
                                                        const from =
                                                            featuredProjectDragIndexRef.current;
                                                        featuredProjectDragIndexRef.current =
                                                            null;
                                                        if (from === null)
                                                            return;
                                                        void reorderFeaturedPortfolioProjects(
                                                            from,
                                                            index
                                                        );
                                                    }}
                                                    className="flex items-center gap-3 rounded-lg border border-(--color-border) bg-(--color-surface-subtle) p-3"
                                                >
                                                    <LocalizedElement
                                                        as="span"
                                                        messageProps={{
                                                            "aria-label": {
                                                                text: "{0}번째 대표 프로젝트",
                                                                values: [
                                                                    index + 1,
                                                                ],
                                                            },
                                                        }}
                                                        aria-label={`${index + 1}번째 대표 프로젝트`}
                                                        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-(--color-accent) text-sm font-bold text-(--color-on-accent)"
                                                    >
                                                        {index + 1}
                                                    </LocalizedElement>
                                                    <LocalizedElement
                                                        as={GripVertical}
                                                        translatedProps={[
                                                            "aria-label",
                                                        ]}
                                                        className="shrink-0 cursor-grab text-(--color-muted)"
                                                        aria-label="드래그로 순서 변경"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate font-semibold text-(--color-foreground)">
                                                            {project.title}
                                                        </p>
                                                        {project.description ? (
                                                            <p className="mt-0.5 line-clamp-1 text-sm text-(--color-muted)">
                                                                {
                                                                    project.description
                                                                }
                                                            </p>
                                                        ) : null}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void toggleFeaturedPortfolioProject(
                                                                project,
                                                                false
                                                            )
                                                        }
                                                        className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"제외"}
                                                        />
                                                    </button>
                                                </div>
                                            )
                                        )}
                                    </div>
                                ) : (
                                    <p className="rounded-lg border border-dashed border-(--color-border) px-4 py-5 text-sm text-(--color-muted)">
                                        <LocalizedText
                                            text={
                                                "아직 선택된 대표 프로젝트가 없습니다."
                                            }
                                        />
                                    </p>
                                )}

                                <div className="space-y-2 border-t border-(--color-border) pt-5">
                                    <h4 className="font-semibold text-(--color-foreground)">
                                        <LocalizedText
                                            text={"Portfolio에서 가져오기"}
                                        />
                                    </h4>
                                    {selectablePortfolioProjects.length > 0 ? (
                                        <div className="space-y-2">
                                            {selectablePortfolioProjects.map(
                                                (project) => (
                                                    <div
                                                        key={project.id}
                                                        className="flex items-center gap-3 rounded-lg border border-(--color-border) p-3"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <p className="truncate font-semibold text-(--color-foreground)">
                                                                {project.title}
                                                            </p>
                                                            {project.description ? (
                                                                <p className="mt-0.5 line-clamp-1 text-sm text-(--color-muted)">
                                                                    {
                                                                        project.description
                                                                    }
                                                                </p>
                                                            ) : null}
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={
                                                                featuredPortfolioProjects.length >=
                                                                5
                                                            }
                                                            onClick={() =>
                                                                void toggleFeaturedPortfolioProject(
                                                                    project,
                                                                    true
                                                                )
                                                            }
                                                            className="rounded-lg bg-(--color-accent) px-3 py-2 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                                                        >
                                                            <LocalizedText
                                                                text={
                                                                    "대표 프로젝트에 추가"
                                                                }
                                                            />
                                                        </button>
                                                    </div>
                                                )
                                            )}
                                        </div>
                                    ) : (
                                        <p className="text-sm text-(--color-muted)">
                                            <LocalizedText
                                                text={
                                                    "이 직무 분야에 추가할 Published Portfolio 프로젝트가 없습니다."
                                                }
                                            />
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>
                    <section className="hidden space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={resumeData.projects?.emoji || ""}
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                projects: {
                                                    ...(resumeData.projects || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText
                                        text={
                                            "대표 프로젝트 / 프로젝트 (Projects)"
                                        }
                                    />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-projects"
                                        checked={
                                            resumeData.projects?.showEmoji ===
                                            true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                projects: {
                                                    ...(resumeData.projects || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-projects"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setBackupData(resumeData);
                                    const newProj: ResumeProject = {
                                        name: "",
                                        sections: [
                                            { title: "설명", content: "" },
                                            { title: "성과", content: "" },
                                        ],
                                        jobField: activeJobField || undefined,
                                    };
                                    setResumeData({
                                        ...resumeData,
                                        projects: {
                                            ...(resumeData.projects || {
                                                showEmoji: false,
                                                emoji: "✔️",
                                                entries: [],
                                            }),
                                            entries: [
                                                newProj,
                                                ...(resumeData.projects
                                                    ?.entries || []),
                                            ],
                                        },
                                    });
                                    setEditingProject(0);
                                }}
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                            >
                                <LocalizedText text={"+ 프로젝트 추가"} />
                            </button>
                        </div>
                        <p className="rounded-lg border border-(--color-border) bg-(--color-surface-subtle) px-4 py-3 text-sm leading-relaxed text-(--color-muted)">
                            <LocalizedText
                                text={
                                    "Web 이력서는 이 목록의 순서대로 최대 5건을 대표 프로젝트로 표시합니다. 드래그로 순서를 바꾸고, 각 프로젝트의 연결과 설명은 여기서 편집하세요."
                                }
                            />
                        </p>

                        {/* 직무 분야 필터 */}
                        {jobFields.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                <button
                                    onClick={() => setFilterJobField(null)}
                                    className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${filterJobField === null ? "bg-(--color-accent) text-(--color-on-accent)" : "border border-(--color-border) text-(--color-muted) hover:text-(--color-foreground)"}`}
                                >
                                    <LocalizedText text={"전체"} />
                                </button>
                                {jobFields.map((jf) => (
                                    <button
                                        key={jf.id}
                                        onClick={() =>
                                            setFilterJobField(
                                                filterJobField === jf.id
                                                    ? null
                                                    : jf.id
                                            )
                                        }
                                        className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${filterJobField === jf.id ? "bg-(--color-accent) text-(--color-on-accent)" : "border border-(--color-border) text-(--color-muted) hover:text-(--color-foreground)"}`}
                                    >
                                        {jf.emoji ? `${jf.emoji} ` : ""}
                                        {jf.name}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="space-y-4">
                            {resumeData.projects?.entries.map((proj, idx) => {
                                if (
                                    filterJobField &&
                                    !matchesJobField(
                                        proj.jobField,
                                        filterJobField
                                    )
                                )
                                    return null;
                                return (
                                    <div
                                        key={idx}
                                        draggable={editingProject !== idx}
                                        onDragStart={() => {
                                            dragSrcRef.current = {
                                                type: "project",
                                                idx,
                                            };
                                        }}
                                        onDragOver={(e) => e.preventDefault()}
                                        onDrop={() => {
                                            if (
                                                dragSrcRef.current?.type !==
                                                    "project" ||
                                                dragSrcRef.current.idx === idx
                                            )
                                                return;
                                            setResumeData({
                                                ...resumeData,
                                                projects: {
                                                    ...resumeData.projects!,
                                                    entries: reorderArray(
                                                        resumeData.projects!
                                                            .entries,
                                                        dragSrcRef.current.idx,
                                                        idx
                                                    ),
                                                },
                                            });
                                            dragSrcRef.current = null;
                                        }}
                                        className="rounded-lg border border-(--color-border) bg-transparent p-4"
                                    >
                                        {editingProject === idx ? (
                                            <div className="space-y-4">
                                                <div className="tablet:grid-cols-2 grid grid-cols-1 gap-4">
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="프로젝트명"
                                                        value={proj.name || ""}
                                                        onChange={(v) => {
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p[idx].name = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="역할 (Roles, 쉼표 구분)"
                                                        value={
                                                            proj.roles?.join(
                                                                ", "
                                                            ) || ""
                                                        }
                                                        onChange={(v) => {
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p[idx].roles = v
                                                                .split(",")
                                                                .map((s) =>
                                                                    s.trim()
                                                                );
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <div className="flex flex-col space-y-1">
                                                        <label className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={"시작일"}
                                                            />
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={
                                                                proj.startDate ||
                                                                ""
                                                            }
                                                            onChange={(e) => {
                                                                const p = [
                                                                    ...resumeData
                                                                        .projects!
                                                                        .entries,
                                                                ];
                                                                p[idx] = {
                                                                    ...p[idx],
                                                                    startDate:
                                                                        e.target
                                                                            .value,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    projects: {
                                                                        ...(resumeData.projects || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            p,
                                                                    },
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                        />
                                                    </div>
                                                    <div className="flex flex-col space-y-1">
                                                        <label className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={"종료일"}
                                                            />
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={
                                                                proj.endDate ||
                                                                ""
                                                            }
                                                            onChange={(e) => {
                                                                const p = [
                                                                    ...resumeData
                                                                        .projects!
                                                                        .entries,
                                                                ];
                                                                p[idx] = {
                                                                    ...p[idx],
                                                                    endDate:
                                                                        e.target
                                                                            .value,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    projects: {
                                                                        ...(resumeData.projects || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            p,
                                                                    },
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                        />
                                                    </div>
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                            "placeholder",
                                                        ]}
                                                        label="라이브 URL"
                                                        value={proj.url || ""}
                                                        onChange={(v) => {
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p[idx].url = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                        placeholder="https://..."
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                            "placeholder",
                                                        ]}
                                                        label="URL 표시 텍스트 (기본: 라이브 URL)"
                                                        value={
                                                            proj.urlLabel || ""
                                                        }
                                                        onChange={(v) => {
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p[idx].urlLabel = v;
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                        placeholder="예: 게임 시연 영상, 발표 자료"
                                                    />
                                                </div>
                                                <label className="flex cursor-pointer items-center gap-2 text-sm text-(--color-muted)">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            proj.hideDays ||
                                                            false
                                                        }
                                                        onChange={(e) => {
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p[idx] = {
                                                                ...p[idx],
                                                                hideDays:
                                                                    e.target
                                                                        .checked,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                        className="accent-(--color-accent)"
                                                    />
                                                    <LocalizedText
                                                        text={
                                                            "날짜에서 일(Day) 숨기기"
                                                        }
                                                    />
                                                </label>
                                                {/* 자유 양식 섹션 목록 */}
                                                <div className="space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={
                                                                    "섹션 목록"
                                                                }
                                                            />
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const p = [
                                                                    ...resumeData
                                                                        .projects!
                                                                        .entries,
                                                                ];
                                                                const sections =
                                                                    [
                                                                        ...(p[
                                                                            idx
                                                                        ]
                                                                            .sections ||
                                                                            []),
                                                                        {
                                                                            title: "",
                                                                            content:
                                                                                "",
                                                                        },
                                                                    ];
                                                                p[idx] = {
                                                                    ...p[idx],
                                                                    sections,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    projects: {
                                                                        ...(resumeData.projects || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            p,
                                                                    },
                                                                });
                                                            }}
                                                            className="rounded-lg border border-(--color-border) px-3 py-1 text-sm text-(--color-muted) hover:text-(--color-foreground)"
                                                        >
                                                            <LocalizedText
                                                                text={
                                                                    "+ 섹션 추가"
                                                                }
                                                            />
                                                        </button>
                                                    </div>
                                                    {(proj.sections || []).map(
                                                        (sec, sIdx) => (
                                                            <div
                                                                key={sIdx}
                                                                className="space-y-2 rounded-lg border border-(--color-border) p-3"
                                                            >
                                                                <div className="flex items-center gap-2">
                                                                    <LocalizedElement
                                                                        as="input"
                                                                        translatedProps={[
                                                                            "placeholder",
                                                                        ]}
                                                                        type="text"
                                                                        value={
                                                                            sec.title
                                                                        }
                                                                        placeholder="섹션 제목"
                                                                        onChange={(
                                                                            e
                                                                        ) => {
                                                                            const p =
                                                                                [
                                                                                    ...resumeData
                                                                                        .projects!
                                                                                        .entries,
                                                                                ];
                                                                            const sections =
                                                                                p[
                                                                                    idx
                                                                                ].sections!.map(
                                                                                    (
                                                                                        s,
                                                                                        i
                                                                                    ) =>
                                                                                        i ===
                                                                                        sIdx
                                                                                            ? {
                                                                                                  ...s,
                                                                                                  title: e
                                                                                                      .target
                                                                                                      .value,
                                                                                              }
                                                                                            : s
                                                                                );
                                                                            p[
                                                                                idx
                                                                            ] =
                                                                                {
                                                                                    ...p[
                                                                                        idx
                                                                                    ],
                                                                                    sections,
                                                                                };
                                                                            setResumeData(
                                                                                {
                                                                                    ...resumeData,
                                                                                    projects:
                                                                                        {
                                                                                            ...resumeData.projects!,
                                                                                            entries:
                                                                                                p,
                                                                                        },
                                                                                }
                                                                            );
                                                                        }}
                                                                        className="flex-1 rounded-lg border border-(--color-border) bg-transparent px-3 py-1.5 text-sm font-medium text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const p =
                                                                                [
                                                                                    ...resumeData
                                                                                        .projects!
                                                                                        .entries,
                                                                                ];
                                                                            const sections =
                                                                                p[
                                                                                    idx
                                                                                ].sections!.filter(
                                                                                    (
                                                                                        _,
                                                                                        i
                                                                                    ) =>
                                                                                        i !==
                                                                                        sIdx
                                                                                );
                                                                            p[
                                                                                idx
                                                                            ] =
                                                                                {
                                                                                    ...p[
                                                                                        idx
                                                                                    ],
                                                                                    sections,
                                                                                };
                                                                            setResumeData(
                                                                                {
                                                                                    ...resumeData,
                                                                                    projects:
                                                                                        {
                                                                                            ...resumeData.projects!,
                                                                                            entries:
                                                                                                p,
                                                                                        },
                                                                                }
                                                                            );
                                                                        }}
                                                                        className="rounded-lg bg-red-600 px-2 py-1 text-xs text-white hover:opacity-90"
                                                                    >
                                                                        <LocalizedText
                                                                            text={
                                                                                "삭제"
                                                                            }
                                                                        />
                                                                    </button>
                                                                </div>
                                                                <LocalizedElement
                                                                    as="textarea"
                                                                    translatedProps={[
                                                                        "placeholder",
                                                                    ]}
                                                                    value={
                                                                        sec.content
                                                                    }
                                                                    placeholder="내용"
                                                                    rows={3}
                                                                    onChange={(
                                                                        e
                                                                    ) => {
                                                                        const p =
                                                                            [
                                                                                ...resumeData
                                                                                    .projects!
                                                                                    .entries,
                                                                            ];
                                                                        const sections =
                                                                            p[
                                                                                idx
                                                                            ].sections!.map(
                                                                                (
                                                                                    s,
                                                                                    i
                                                                                ) =>
                                                                                    i ===
                                                                                    sIdx
                                                                                        ? {
                                                                                              ...s,
                                                                                              content:
                                                                                                  e
                                                                                                      .target
                                                                                                      .value,
                                                                                          }
                                                                                        : s
                                                                            );
                                                                        p[idx] =
                                                                            {
                                                                                ...p[
                                                                                    idx
                                                                                ],
                                                                                sections,
                                                                            };
                                                                        setResumeData(
                                                                            {
                                                                                ...resumeData,
                                                                                projects:
                                                                                    {
                                                                                        ...(resumeData.projects || {
                                                                                            showEmoji: false,
                                                                                            emoji: "✔️",
                                                                                            entries:
                                                                                                [],
                                                                                        }),
                                                                                        entries:
                                                                                            p,
                                                                                    },
                                                                            }
                                                                        );
                                                                    }}
                                                                    className="w-full resize-y rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                                                />
                                                                <label className="flex cursor-pointer items-center gap-2 text-sm text-(--color-muted)">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={
                                                                            sec.markdown ||
                                                                            false
                                                                        }
                                                                        onChange={(
                                                                            e
                                                                        ) => {
                                                                            const p =
                                                                                [
                                                                                    ...resumeData
                                                                                        .projects!
                                                                                        .entries,
                                                                                ];
                                                                            const sections =
                                                                                p[
                                                                                    idx
                                                                                ].sections!.map(
                                                                                    (
                                                                                        s,
                                                                                        i
                                                                                    ) =>
                                                                                        i ===
                                                                                        sIdx
                                                                                            ? {
                                                                                                  ...s,
                                                                                                  markdown:
                                                                                                      e
                                                                                                          .target
                                                                                                          .checked,
                                                                                              }
                                                                                            : s
                                                                                );
                                                                            p[
                                                                                idx
                                                                            ] =
                                                                                {
                                                                                    ...p[
                                                                                        idx
                                                                                    ],
                                                                                    sections,
                                                                                };
                                                                            setResumeData(
                                                                                {
                                                                                    ...resumeData,
                                                                                    projects:
                                                                                        {
                                                                                            ...resumeData.projects!,
                                                                                            entries:
                                                                                                p,
                                                                                        },
                                                                                }
                                                                            );
                                                                        }}
                                                                        className="accent-(--color-accent)"
                                                                    />
                                                                    <LocalizedText
                                                                        text={
                                                                            "마크다운으로 렌더링"
                                                                        }
                                                                    />
                                                                </label>
                                                            </div>
                                                        )
                                                    )}
                                                </div>
                                                <JobFieldSelector
                                                    value={proj.jobField}
                                                    fields={jobFields}
                                                    onChange={(v) => {
                                                        const p = [
                                                            ...resumeData
                                                                .projects!
                                                                .entries,
                                                        ];
                                                        p[idx].jobField = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            projects: {
                                                                ...(resumeData.projects || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: p,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <div className="flex justify-end gap-2 pt-2">
                                                    <button
                                                        onClick={() => {
                                                            if (backupData)
                                                                setResumeData(
                                                                    backupData
                                                                );
                                                            setEditingProject(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg border border-(--color-border) px-4 py-1.5 text-sm font-medium text-(--color-muted) hover:text-(--color-foreground)"
                                                    >
                                                        <LocalizedText
                                                            text={"취소"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(null);
                                                            setEditingProject(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                    >
                                                        <LocalizedText
                                                            text={"완료"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex items-start gap-2">
                                                <LocalizedElement
                                                    as="span"
                                                    translatedProps={["title"]}
                                                    className="mt-1 cursor-grab text-lg text-(--color-muted) select-none"
                                                    title="드래그로 순서 변경"
                                                >
                                                    ⠿
                                                </LocalizedElement>
                                                <div className="mr-12 flex-1">
                                                    <h4 className="font-semibold text-(--color-foreground)">
                                                        {proj.name}
                                                    </h4>
                                                    <p className="text-sm text-(--color-muted)">
                                                        {proj.description?.substring(
                                                            0,
                                                            100
                                                        )}
                                                        {proj.description &&
                                                        proj.description
                                                            .length > 100
                                                            ? "..."
                                                            : ""}
                                                    </p>
                                                    {(proj.startDate ||
                                                        proj.endDate) && (
                                                        <p className="mt-1 text-sm font-medium text-(--color-muted)">
                                                            {proj.startDate || (
                                                                <LocalizedText
                                                                    text={
                                                                        "시작일 미정"
                                                                    }
                                                                />
                                                            )}{" "}
                                                            ~{" "}
                                                            {proj.endDate || (
                                                                <LocalizedText
                                                                    text={
                                                                        "진행 중"
                                                                    }
                                                                />
                                                            )}
                                                        </p>
                                                    )}
                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                        <JobFieldBadges
                                                            value={
                                                                proj.jobField
                                                            }
                                                            fields={jobFields}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="flex gap-2">
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(
                                                                resumeData
                                                            );
                                                            // sections가 없으면 기존 description/highlights로 초기화
                                                            if (
                                                                !resumeData
                                                                    .projects!
                                                                    .entries[
                                                                    idx
                                                                ].sections
                                                            ) {
                                                                const p = [
                                                                    ...resumeData
                                                                        .projects!
                                                                        .entries,
                                                                ];
                                                                p[idx] = {
                                                                    ...p[idx],
                                                                    sections: [
                                                                        {
                                                                            title: "설명",
                                                                            content:
                                                                                p[
                                                                                    idx
                                                                                ]
                                                                                    .description ||
                                                                                "",
                                                                        },
                                                                        {
                                                                            title: "성과",
                                                                            content:
                                                                                p[
                                                                                    idx
                                                                                ].highlights?.join(
                                                                                    "\n"
                                                                                ) ||
                                                                                "",
                                                                        },
                                                                    ],
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    projects: {
                                                                        ...(resumeData.projects || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            p,
                                                                    },
                                                                });
                                                            }
                                                            setEditingProject(
                                                                idx
                                                            );
                                                        }}
                                                        className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"수정"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            // 항목을 복사해 맨 앞에 추가 후 편집 모드 진입
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            const copy = {
                                                                ...p[idx],
                                                                jobField:
                                                                    activeJobField ||
                                                                    undefined,
                                                            };
                                                            p.unshift(copy);
                                                            setBackupData(
                                                                resumeData
                                                            );
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                            setEditingProject(
                                                                0
                                                            );
                                                        }}
                                                        className="rounded-lg border border-(--color-border) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-muted) transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"복사"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={async () => {
                                                            const ok =
                                                                await confirm({
                                                                    title: "프로젝트 삭제",
                                                                    description:
                                                                        "삭제하시겠습니까?",
                                                                    confirmText:
                                                                        "삭제",
                                                                    cancelText:
                                                                        "취소",
                                                                    variant:
                                                                        "destructive",
                                                                });
                                                            if (!ok) return;
                                                            const p = [
                                                                ...resumeData
                                                                    .projects!
                                                                    .entries,
                                                            ];
                                                            p.splice(idx, 1);
                                                            setResumeData({
                                                                ...resumeData,
                                                                projects: {
                                                                    ...(resumeData.projects || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: p,
                                                                },
                                                            });
                                                        }}
                                                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"삭제"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                </div>

                {/* 학력 (Education) */}
                <div
                    data-resume-section="education"
                    style={sectionWrapperStyle("education")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={
                                            resumeData.education?.emoji || ""
                                        }
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                education: {
                                                    ...(resumeData.education || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"학력 (Education)"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-education"
                                        checked={
                                            resumeData.education?.showEmoji ===
                                            true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                education: {
                                                    ...(resumeData.education || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-education"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setBackupData(resumeData);
                                    const newEd: ResumeEducation = {
                                        institution: "",
                                        area: "",
                                        studyType: "",
                                    };
                                    setResumeData({
                                        ...resumeData,
                                        education: {
                                            ...(resumeData.education || {
                                                showEmoji: false,
                                                emoji: "✔️",
                                                entries: [],
                                            }),
                                            entries: [
                                                newEd,
                                                ...(resumeData.education
                                                    ?.entries || []),
                                            ],
                                        },
                                    });
                                    setEditingEducation(0);
                                }}
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                            >
                                <LocalizedText text={"+ 학력 추가"} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            {resumeData.education?.entries.map((ed, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-lg border border-(--color-border) bg-transparent p-4"
                                >
                                    {editingEducation === idx ? (
                                        <div className="space-y-4">
                                            <div className="tablet:grid-cols-2 grid grid-cols-1 gap-4">
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="학교/기관명"
                                                    value={ed.institution || ""}
                                                    onChange={(v) => {
                                                        const e = [
                                                            ...resumeData
                                                                .education!
                                                                .entries,
                                                        ];
                                                        e[idx].institution = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            education: {
                                                                ...(resumeData.education || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: e,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="전공/분야 (Area)"
                                                    value={ed.area || ""}
                                                    onChange={(v) => {
                                                        const e = [
                                                            ...resumeData
                                                                .education!
                                                                .entries,
                                                        ];
                                                        e[idx].area = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            education: {
                                                                ...(resumeData.education || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: e,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="학교 지역"
                                                    value={ed.location || ""}
                                                    onChange={(v) => {
                                                        const e = [
                                                            ...resumeData
                                                                .education!
                                                                .entries,
                                                        ];
                                                        e[idx].location = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            education: {
                                                                ...(resumeData.education || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: e,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={["label"]}
                                                    label="학위 (Study Type)"
                                                    value={ed.studyType || ""}
                                                    onChange={(v) => {
                                                        const e = [
                                                            ...resumeData
                                                                .education!
                                                                .entries,
                                                        ];
                                                        e[idx].studyType = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            education: {
                                                                ...(resumeData.education || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: e,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <div className="flex flex-col space-y-1">
                                                    <label className="text-sm font-medium text-(--color-muted)">
                                                        <LocalizedText
                                                            text={"시작일"}
                                                        />
                                                    </label>
                                                    <input
                                                        type="date"
                                                        value={
                                                            ed.startDate || ""
                                                        }
                                                        onChange={(ev) => {
                                                            const e = [
                                                                ...resumeData
                                                                    .education!
                                                                    .entries,
                                                            ];
                                                            e[idx] = {
                                                                ...e[idx],
                                                                startDate:
                                                                    ev.target
                                                                        .value,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                education: {
                                                                    ...(resumeData.education || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: e,
                                                                },
                                                            });
                                                        }}
                                                        className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                    />
                                                </div>
                                                <div className="flex flex-col space-y-1">
                                                    <label className="text-sm font-medium text-(--color-muted)">
                                                        <LocalizedText
                                                            text={"종료일"}
                                                        />
                                                    </label>
                                                    <input
                                                        type="date"
                                                        value={ed.endDate || ""}
                                                        onChange={(ev) => {
                                                            const e = [
                                                                ...resumeData
                                                                    .education!
                                                                    .entries,
                                                            ];
                                                            e[idx] = {
                                                                ...e[idx],
                                                                endDate:
                                                                    ev.target
                                                                        .value,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                education: {
                                                                    ...(resumeData.education || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: e,
                                                                },
                                                            });
                                                        }}
                                                        className="w-full rounded-lg border border-(--color-border) bg-(--color-surface) px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                    />
                                                </div>
                                            </div>
                                            {/* GPA 입력 */}
                                            <div className="flex items-end gap-3">
                                                <div className="flex flex-col space-y-1">
                                                    <label className="text-sm font-medium text-(--color-muted)">
                                                        <LocalizedText
                                                            text={"Max GPA"}
                                                        />
                                                    </label>
                                                    <select
                                                        value={ed.gpaMax ?? 4.5}
                                                        onChange={(ev) => {
                                                            const newMax =
                                                                parseFloat(
                                                                    ev.target
                                                                        .value
                                                                ) as 4 | 4.5;
                                                            const e = [
                                                                ...resumeData
                                                                    .education!
                                                                    .entries,
                                                            ];
                                                            // 기존 gpa 비례 환산
                                                            if (
                                                                e[idx].gpa !=
                                                                null
                                                            ) {
                                                                const oldMax =
                                                                    e[idx]
                                                                        .gpaMax ??
                                                                    4.5;
                                                                e[idx].gpa =
                                                                    Math.round(
                                                                        (e[idx]
                                                                            .gpa! /
                                                                            oldMax) *
                                                                            newMax *
                                                                            100
                                                                    ) / 100;
                                                            }
                                                            e[idx].gpaMax =
                                                                newMax;
                                                            setResumeData({
                                                                ...resumeData,
                                                                education: {
                                                                    ...(resumeData.education || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: e,
                                                                },
                                                            });
                                                        }}
                                                        className="rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm text-(--color-foreground) focus:border-(--color-accent) focus:outline-none"
                                                    >
                                                        <option value={4.5}>
                                                            4.5
                                                        </option>
                                                        <option value={4}>
                                                            4.0
                                                        </option>
                                                    </select>
                                                </div>
                                                <div className="flex flex-col space-y-1">
                                                    <label className="text-sm font-medium text-(--color-muted)">
                                                        <LocalizedText
                                                            text={"GPA"}
                                                        />
                                                    </label>
                                                    <LocalizedElement
                                                        as="input"
                                                        translatedProps={[
                                                            "placeholder",
                                                        ]}
                                                        type="number"
                                                        min={0}
                                                        max={ed.gpaMax ?? 4.5}
                                                        step={0.01}
                                                        value={ed.gpa ?? ""}
                                                        onChange={(ev) => {
                                                            const raw =
                                                                parseFloat(
                                                                    ev.target
                                                                        .value
                                                                );
                                                            const max =
                                                                ed.gpaMax ??
                                                                4.5;
                                                            const e = [
                                                                ...resumeData
                                                                    .education!
                                                                    .entries,
                                                            ];
                                                            e[idx].gpa = isNaN(
                                                                raw
                                                            )
                                                                ? undefined
                                                                : Math.min(
                                                                      max,
                                                                      Math.max(
                                                                          0,
                                                                          raw
                                                                      )
                                                                  );
                                                            setResumeData({
                                                                ...resumeData,
                                                                education: {
                                                                    ...(resumeData.education || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: e,
                                                                },
                                                            });
                                                        }}
                                                        placeholder="예: 4.2"
                                                        className="w-28 rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                                    />
                                                </div>
                                                <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm text-(--color-muted)">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            ed.hideGpa || false
                                                        }
                                                        onChange={(ev) => {
                                                            const e = [
                                                                ...resumeData
                                                                    .education!
                                                                    .entries,
                                                            ];
                                                            e[idx] = {
                                                                ...e[idx],
                                                                hideGpa:
                                                                    ev.target
                                                                        .checked,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                education: {
                                                                    ...resumeData.education!,
                                                                    entries: e,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedText
                                                        text={"GPA 숨기기"}
                                                    />
                                                </label>
                                            </div>
                                            <div className="flex justify-end gap-2 pt-2">
                                                <button
                                                    onClick={() => {
                                                        if (backupData)
                                                            setResumeData(
                                                                backupData
                                                            );
                                                        setEditingEducation(
                                                            null
                                                        );
                                                    }}
                                                    className="rounded-lg border border-(--color-border) px-4 py-1.5 text-sm font-medium text-(--color-muted) hover:text-(--color-foreground)"
                                                >
                                                    <LocalizedText
                                                        text={"취소"}
                                                    />
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setBackupData(null);
                                                        setEditingEducation(
                                                            null
                                                        );
                                                    }}
                                                    className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                >
                                                    <LocalizedText
                                                        text={"완료"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-start justify-between">
                                            <div className="mr-12">
                                                <h4 className="font-semibold text-(--color-foreground)">
                                                    {ed.institution}
                                                </h4>
                                                <p className="text-sm text-(--color-muted)">
                                                    <LocalizedRichText
                                                        text={
                                                            "{0} in {1} ({2} ~ {3})"
                                                        }
                                                        values={[
                                                            ed.studyType,
                                                            ed.area,
                                                            ed.startDate,
                                                            ed.endDate,
                                                        ]}
                                                    />
                                                </p>
                                            </div>
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => {
                                                        setBackupData(
                                                            resumeData
                                                        );
                                                        setEditingEducation(
                                                            idx
                                                        );
                                                    }}
                                                    className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                                                >
                                                    <LocalizedText
                                                        text={"수정"}
                                                    />
                                                </button>
                                                <button
                                                    onClick={async () => {
                                                        const ok =
                                                            await confirm({
                                                                title: "교육 삭제",
                                                                description:
                                                                    "삭제하시겠습니까?",
                                                                confirmText:
                                                                    "삭제",
                                                                cancelText:
                                                                    "취소",
                                                                variant:
                                                                    "destructive",
                                                            });
                                                        if (!ok) return;
                                                        const e = [
                                                            ...resumeData
                                                                .education!
                                                                .entries,
                                                        ];
                                                        e.splice(idx, 1);
                                                        setResumeData({
                                                            ...resumeData,
                                                            education: {
                                                                ...(resumeData.education || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: e,
                                                            },
                                                        });
                                                    }}
                                                    className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                >
                                                    <LocalizedText
                                                        text={"삭제"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                <div
                    data-resume-section="training"
                    style={sectionWrapperStyle("training")}
                >
                    <ResumeTrainingEditor
                        resume={resumeData}
                        jobFields={jobFields}
                        activeJobField={activeJobField}
                        onChange={setResumeData}
                    />
                </div>

                {/* 수상 (Awards) */}
                <div
                    data-resume-section="awards"
                    style={sectionWrapperStyle("awards")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={resumeData.awards?.emoji || ""}
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                awards: {
                                                    ...(resumeData.awards || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"수상 (Awards)"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-awards"
                                        checked={
                                            resumeData.awards?.showEmoji ===
                                            true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                awards: {
                                                    ...(resumeData.awards || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-awards"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setBackupData(resumeData);
                                    const newAward: ResumeAward = {
                                        title: "",
                                        position: "",
                                        date: "",
                                        awarder: "",
                                        summary: "",
                                        jobField: jobFields.map(
                                            (jobField) => jobField.id
                                        ),
                                    };
                                    setResumeData({
                                        ...resumeData,
                                        awards: {
                                            ...(resumeData.awards || {
                                                showEmoji: false,
                                                emoji: "✔️",
                                                entries: [],
                                            }),
                                            entries: [
                                                newAward,
                                                ...(resumeData.awards
                                                    ?.entries || []),
                                            ],
                                        },
                                    });
                                    setEditingAward(0);
                                }}
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                            >
                                <LocalizedText text={"+ 수상 추가"} />
                            </button>
                        </div>
                        <div className="space-y-4">
                            {(resumeData.awards?.entries || []).map(
                                (award, idx) => (
                                    <div
                                        key={idx}
                                        className="rounded-lg border border-(--color-border) bg-transparent p-4"
                                    >
                                        {editingAward === idx ? (
                                            <div className="space-y-4">
                                                <div className="tablet:grid-cols-2 grid grid-cols-1 gap-4">
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="수상명"
                                                        value={
                                                            award.title || ""
                                                        }
                                                        onChange={(v) => {
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a[idx] = {
                                                                ...a[idx],
                                                                title: v,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="수여기관"
                                                        value={
                                                            award.awarder || ""
                                                        }
                                                        onChange={(v) => {
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a[idx] = {
                                                                ...a[idx],
                                                                awarder: v,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="수상 등급"
                                                        value={
                                                            award.position || ""
                                                        }
                                                        onChange={(v) => {
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a[idx] = {
                                                                ...a[idx],
                                                                position: v,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                    <LocalizedElement
                                                        as={InputField}
                                                        translatedProps={[
                                                            "label",
                                                        ]}
                                                        label="날짜 (YYYY-MM)"
                                                        value={award.date || ""}
                                                        onChange={(v) => {
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a[idx] = {
                                                                ...a[idx],
                                                                date: v,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                    />
                                                </div>
                                                <JobFieldSelector
                                                    value={award.jobField}
                                                    fields={jobFields}
                                                    onChange={(v) => {
                                                        const a = [
                                                            ...(resumeData
                                                                .awards
                                                                ?.entries ||
                                                                []),
                                                        ];
                                                        a[idx] = {
                                                            ...a[idx],
                                                            jobField: v,
                                                        };
                                                        setResumeData({
                                                            ...resumeData,
                                                            awards: {
                                                                ...(resumeData.awards || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: a,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <ResumeAwardImageField
                                                    image={award.image}
                                                    onChange={(image) => {
                                                        const a = [
                                                            ...(resumeData
                                                                .awards
                                                                ?.entries ||
                                                                []),
                                                        ];
                                                        a[idx] = {
                                                            ...a[idx],
                                                            image,
                                                        };
                                                        setResumeData({
                                                            ...resumeData,
                                                            awards: {
                                                                ...(resumeData.awards || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: a,
                                                            },
                                                        });
                                                    }}
                                                />
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between">
                                                        <label className="text-sm font-medium text-(--color-muted)">
                                                            <LocalizedText
                                                                text={"내용"}
                                                            />
                                                        </label>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const a = [
                                                                    ...(resumeData
                                                                        .awards
                                                                        ?.entries ||
                                                                        []),
                                                                ];
                                                                a[idx] = {
                                                                    ...a[idx],
                                                                    markdown:
                                                                        !a[idx]
                                                                            .markdown,
                                                                };
                                                                setResumeData({
                                                                    ...resumeData,
                                                                    awards: {
                                                                        ...(resumeData.awards || {
                                                                            showEmoji: false,
                                                                            emoji: "✔️",
                                                                            entries:
                                                                                [],
                                                                        }),
                                                                        entries:
                                                                            a,
                                                                    },
                                                                });
                                                            }}
                                                            className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                                                                award.markdown
                                                                    ? "bg-(--color-accent) text-(--color-on-accent)"
                                                                    : "border border-(--color-border) text-(--color-muted)"
                                                            }`}
                                                        >
                                                            <LocalizedText
                                                                text={
                                                                    "Markdown"
                                                                }
                                                            />
                                                        </button>
                                                    </div>
                                                    <LocalizedElement
                                                        as="textarea"
                                                        messageProps={{
                                                            placeholder:
                                                                award.markdown
                                                                    ? {
                                                                          text: "마크다운 형식으로 작성",
                                                                      }
                                                                    : {
                                                                          text: "수상 내용",
                                                                      },
                                                        }}
                                                        value={
                                                            award.summary || ""
                                                        }
                                                        onChange={(e) => {
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a[idx] = {
                                                                ...a[idx],
                                                                summary:
                                                                    e.target
                                                                        .value,
                                                            };
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                        rows={3}
                                                        placeholder={
                                                            award.markdown
                                                                ? "마크다운 형식으로 작성"
                                                                : "수상 내용"
                                                        }
                                                        className="w-full resize-y rounded-lg border border-(--color-border) bg-transparent px-3 py-2 text-sm text-(--color-foreground) placeholder-(--color-muted) focus:border-(--color-accent) focus:outline-none"
                                                    />
                                                </div>
                                                <div className="flex justify-end gap-2 pt-2">
                                                    <button
                                                        onClick={() => {
                                                            if (backupData)
                                                                setResumeData(
                                                                    backupData
                                                                );
                                                            setEditingAward(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg border border-(--color-border) px-4 py-1.5 text-sm font-medium text-(--color-muted) hover:text-(--color-foreground)"
                                                    >
                                                        <LocalizedText
                                                            text={"취소"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(null);
                                                            setEditingAward(
                                                                null
                                                            );
                                                        }}
                                                        className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                    >
                                                        <LocalizedText
                                                            text={"완료"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex items-start justify-between">
                                                <div className="mr-12">
                                                    <h4 className="font-semibold text-(--color-foreground)">
                                                        {award.title}
                                                    </h4>
                                                    <p className="text-sm text-(--color-muted)">
                                                        {award.awarder}
                                                        {award.date
                                                            ? ` · ${award.date}`
                                                            : ""}
                                                    </p>
                                                </div>
                                                <div className="flex gap-2">
                                                    <button
                                                        onClick={() => {
                                                            setBackupData(
                                                                resumeData
                                                            );
                                                            setEditingAward(
                                                                idx
                                                            );
                                                        }}
                                                        className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"수정"}
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={async () => {
                                                            const ok =
                                                                await confirm({
                                                                    title: "수상 삭제",
                                                                    description:
                                                                        "삭제하시겠습니까?",
                                                                    confirmText:
                                                                        "삭제",
                                                                    cancelText:
                                                                        "취소",
                                                                    variant:
                                                                        "destructive",
                                                                });
                                                            if (!ok) return;
                                                            const a = [
                                                                ...(resumeData
                                                                    .awards
                                                                    ?.entries ||
                                                                    []),
                                                            ];
                                                            a.splice(idx, 1);
                                                            setResumeData({
                                                                ...resumeData,
                                                                awards: {
                                                                    ...(resumeData.awards || {
                                                                        showEmoji: false,
                                                                        emoji: "✔️",
                                                                        entries:
                                                                            [],
                                                                    }),
                                                                    entries: a,
                                                                },
                                                            });
                                                        }}
                                                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                    >
                                                        <LocalizedText
                                                            text={"삭제"}
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )
                            )}
                        </div>
                    </section>
                </div>

                {/* 스킬 (Skills) */}
                <div
                    data-resume-section="skills"
                    style={sectionWrapperStyle("skills")}
                >
                    <SkillsAdminSection
                        resumeData={resumeData}
                        setResumeData={setResumeData}
                        jobFields={jobFields}
                        onBackup={() => setBackupData(resumeData)}
                    />
                </div>

                {/* 언어 (Languages) */}
                <div
                    data-resume-section="languages"
                    style={sectionWrapperStyle("languages")}
                >
                    <section className="space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="flex items-center text-xl font-bold text-(--color-foreground)">
                                    <SectionEmojiSelector
                                        value={
                                            resumeData.languages?.emoji || ""
                                        }
                                        onChange={(v) => {
                                            setResumeData({
                                                ...resumeData,
                                                languages: {
                                                    ...(resumeData.languages || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    emoji: v,
                                                },
                                            });
                                        }}
                                    />
                                    <LocalizedText text={"언어 (Languages)"} />
                                </h3>
                                <div className="ml-4 flex items-center gap-2">
                                    <Switch
                                        id="show-emojis-languages"
                                        checked={
                                            resumeData.languages?.showEmoji ===
                                            true
                                        }
                                        onCheckedChange={(checked) =>
                                            setResumeData({
                                                ...resumeData,
                                                languages: {
                                                    ...(resumeData.languages || {
                                                        showEmoji: false,
                                                        emoji: "✔️",
                                                        entries: [],
                                                    }),
                                                    showEmoji: checked,
                                                },
                                            })
                                        }
                                    />
                                    <label
                                        htmlFor="show-emojis-languages"
                                        className="cursor-pointer text-sm font-medium text-(--color-muted) select-none"
                                    >
                                        <LocalizedText text={"이모지 표시"} />
                                    </label>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setBackupData(resumeData);
                                    const newLang: ResumeLanguage = {
                                        language: "",
                                        fluency: "",
                                    };
                                    setResumeData({
                                        ...resumeData,
                                        languages: {
                                            ...(resumeData.languages || {
                                                showEmoji: false,
                                                emoji: "✔️",
                                                entries: [],
                                            }),
                                            entries: [
                                                newLang,
                                                ...(resumeData.languages
                                                    ?.entries || []),
                                            ],
                                        },
                                    });
                                    setEditingLanguage(0);
                                }}
                                className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                            >
                                <LocalizedText text={"+ 언어 추가"} />
                            </button>
                        </div>
                        <div className="space-y-4">
                            {resumeData.languages?.entries.map((lang, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-lg border border-(--color-border) bg-transparent p-4"
                                >
                                    {editingLanguage === idx ? (
                                        <div className="space-y-4">
                                            <div className="tablet:grid-cols-2 grid grid-cols-1 gap-4">
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={[
                                                        "label",
                                                        "placeholder",
                                                    ]}
                                                    label="언어"
                                                    value={lang.language || ""}
                                                    onChange={(v) => {
                                                        const l = [
                                                            ...resumeData
                                                                .languages!
                                                                .entries,
                                                        ];
                                                        l[idx].language = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            languages: {
                                                                ...(resumeData.languages || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: l,
                                                            },
                                                        });
                                                    }}
                                                    placeholder="예: Korean, English"
                                                />
                                                <LocalizedElement
                                                    as={InputField}
                                                    translatedProps={[
                                                        "label",
                                                        "placeholder",
                                                    ]}
                                                    label="능숙도 (Fluency)"
                                                    value={lang.fluency || ""}
                                                    onChange={(v) => {
                                                        const l = [
                                                            ...resumeData
                                                                .languages!
                                                                .entries,
                                                        ];
                                                        l[idx].fluency = v;
                                                        setResumeData({
                                                            ...resumeData,
                                                            languages: {
                                                                ...(resumeData.languages || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: l,
                                                            },
                                                        });
                                                    }}
                                                    placeholder="예: Native, Fluent, Intermediate"
                                                />
                                                <div className="tablet:col-span-2 flex min-h-11 items-center gap-3 rounded-lg border border-(--color-border) bg-(--color-surface-subtle) px-3 py-2 text-sm">
                                                    {getLanguageFlagSrc(
                                                        lang.language
                                                    ) ? (
                                                        <>
                                                            <LocalizedElement
                                                                as="img"
                                                                messageProps={{
                                                                    alt: {
                                                                        text: "{0} 국기 미리보기",
                                                                        values: [
                                                                            lang.language || {
                                                                                text: "언어",
                                                                            },
                                                                        ],
                                                                    },
                                                                }}
                                                                src={
                                                                    getLanguageFlagSrc(
                                                                        lang.language
                                                                    )!
                                                                }
                                                                alt={`${lang.language || "언어"} 국기 미리보기`}
                                                                width={32}
                                                                height={24}
                                                                className="h-6 w-8 rounded-sm object-cover shadow-sm"
                                                            />
                                                            <span className="font-medium text-(--color-muted)">
                                                                <LocalizedRichText
                                                                    text={
                                                                        "국기 자동 적용: {0}"
                                                                    }
                                                                    values={[
                                                                        getLanguageCountryCode(
                                                                            lang.language
                                                                        )?.toUpperCase(),
                                                                    ]}
                                                                />
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span className="text-(--color-muted)">
                                                            <LocalizedText
                                                                text={
                                                                    "언어명 또는 BCP 47 언어 코드를 입력하면 대표 국가 국기 자동 적용"
                                                                }
                                                            />
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex justify-end gap-2 pt-2">
                                                <button
                                                    onClick={() => {
                                                        if (backupData)
                                                            setResumeData(
                                                                backupData
                                                            );
                                                        setEditingLanguage(
                                                            null
                                                        );
                                                    }}
                                                    className="rounded-lg border border-(--color-border) px-4 py-1.5 text-sm font-medium text-(--color-muted) hover:text-(--color-foreground)"
                                                >
                                                    <LocalizedText
                                                        text={"취소"}
                                                    />
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setBackupData(null);
                                                        setEditingLanguage(
                                                            null
                                                        );
                                                    }}
                                                    className="rounded-lg bg-green-500 px-4 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-green-400 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
                                                >
                                                    <LocalizedText
                                                        text={"완료"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-start justify-between">
                                            <div>
                                                <h4 className="font-semibold text-(--color-foreground)">
                                                    {lang.language}
                                                </h4>
                                                <p className="text-sm text-(--color-muted)">
                                                    {lang.fluency}
                                                </p>
                                            </div>
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => {
                                                        setBackupData(
                                                            resumeData
                                                        );
                                                        setEditingLanguage(idx);
                                                    }}
                                                    className="rounded-lg bg-(--color-accent) px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-(--color-on-accent) transition-opacity hover:opacity-90"
                                                >
                                                    <LocalizedText
                                                        text={"수정"}
                                                    />
                                                </button>
                                                <button
                                                    onClick={async () => {
                                                        const ok =
                                                            await confirm({
                                                                title: "언어 삭제",
                                                                description:
                                                                    "삭제하시겠습니까?",
                                                                confirmText:
                                                                    "삭제",
                                                                cancelText:
                                                                    "취소",
                                                                variant:
                                                                    "destructive",
                                                            });
                                                        if (!ok) return;
                                                        const l = [
                                                            ...resumeData
                                                                .languages!
                                                                .entries,
                                                        ];
                                                        l.splice(idx, 1);
                                                        setResumeData({
                                                            ...resumeData,
                                                            languages: {
                                                                ...(resumeData.languages || {
                                                                    showEmoji: false,
                                                                    emoji: "✔️",
                                                                    entries: [],
                                                                }),
                                                                entries: l,
                                                            },
                                                        });
                                                    }}
                                                    className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
                                                >
                                                    <LocalizedText
                                                        text={"삭제"}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                {/* Layout Editor mode */}
                {layoutEditMode ? (
                    <div className="min-h-0 flex-1" style={{ order: 9999 }}>
                        <ResumeLayoutEditor
                            resume={resumeData}
                            layout={resumeSectionLayout}
                            onChange={setResumeSectionLayout}
                            theme={resumeLayout}
                            jobFields={jobFields}
                            aboutData={aboutData ?? {}}
                            basicsPresentation={resumeBasicsPresentation}
                        />
                    </div>
                ) : null}
            </div>
        </div>
    );
}
