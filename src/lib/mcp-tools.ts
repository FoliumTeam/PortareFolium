import {
    copyContentVariant,
    isVariantKind,
    validateVariantLocales,
} from "@/lib/content-variants";
import { revalidateLocalizedPath as revalidatePath } from "@/lib/localized-revalidate";
import { getContentLocale, withContentLocale } from "@/lib/content-locale";
import { isLocale } from "@/lib/i18n";
import { serverClient } from "@/lib/supabase";
import { insertAboutDocument } from "@/lib/about-document";
import { unescapeJsxBrackets } from "@/lib/tiptap-markdown";
import type { Resume } from "@/types/resume";
import { mergePortfolioDataPatch } from "@/lib/portfolio";
import type { PortfolioRawRow } from "@/types/portfolio";
import { getPublicJobFields } from "@/lib/public-job-field";
import { PUBLIC_CONTENT_CACHE_TAG } from "@/lib/queries";
import { getApplicationProfileForAdmin } from "@/lib/application-profile";
import type { AgentTokenPermissions } from "@/lib/agent-token";
import type { ApplicationProfileOverrides } from "@/types/application-profile";

const PORTFOLIO_MUTATION_KEYS = [
    "title",
    "description",
    "tags",
    "job_field",
    "thumbnail",
    "content",
    "featured",
    "order_idx",
    "meta_title",
    "meta_description",
    "og_image",
] as const;

const pickPortfolioMutationFields = (
    fields: Record<string, unknown>
): Record<string, unknown> =>
    Object.fromEntries(
        PORTFOLIO_MUTATION_KEYS.flatMap((key) =>
            Object.hasOwn(fields, key) ? [[key, fields[key]]] : []
        )
    );

const getPortfolioDataInput = (value: unknown): Record<string, unknown> => {
    if (value == null) return {};
    if (typeof value !== "object" || Array.isArray(value)) {
        throw new Error("portfolio data는 object여야 합니다.");
    }
    return value as Record<string, unknown>;
};

const withoutPortfolioReviewData = (
    data: Record<string, unknown>
): Record<string, unknown> => {
    const { review: _review, ...publicData } = data;
    return publicData;
};

const toPersistedPortfolioJobField = (value: unknown): unknown => {
    if (typeof value === "string") return value ? [value] : [];
    if (Array.isArray(value)) {
        const first = value.find(
            (item): item is string =>
                typeof item === "string" && item.length > 0
        );
        return first ? [first] : [];
    }
    return value;
};

const revalidateMcpPortfolio = async (slug: string) => {
    const { revalidateTag } = await import("next/cache");
    revalidatePath(`/portfolio/${slug}`);
    revalidatePath("/portfolio");
    const jobFields = await getPublicJobFields();
    for (const jobField of jobFields) {
        revalidatePath(`/${jobField.id}/portfolio/${slug}`);
        revalidatePath(`/${jobField.id}/portfolio`);
        revalidatePath(`/${jobField.id}`);
    }
    revalidatePath("/");
    revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
};

const revalidateMcpPost = async (slug: string) => {
    const { revalidateTag } = await import("next/cache");
    revalidatePath(`/blog/${slug}`);
    revalidatePath("/blog");
    for (const field of await getPublicJobFields()) {
        revalidatePath(`/${field.id}/blog/${slug}`);
        revalidatePath(`/${field.id}/blog`);
        revalidatePath(`/${field.id}`);
    }
    revalidatePath("/");
    revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
};

const revalidateMcpResume = async () => {
    const { revalidateTag } = await import("next/cache");
    revalidatePath("/resume");
    const jobFields = await getPublicJobFields();
    for (const jobField of jobFields) {
        revalidatePath(`/${jobField.id}/resume`);
        revalidatePath(`/${jobField.id}`);
    }
    revalidatePath("/");
    revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
};

export const prepareMcpPortfolioCreate = (
    args: Record<string, unknown>
): Record<string, unknown> => {
    const mutationFields = pickPortfolioMutationFields(args);
    if (Object.hasOwn(mutationFields, "job_field")) {
        mutationFields.job_field = toPersistedPortfolioJobField(
            mutationFields.job_field
        );
    }
    const createFields = sanitizeContentField({
        slug: args.slug,
        ...mutationFields,
        data: withoutPortfolioReviewData(
            mergePortfolioDataPatch({}, getPortfolioDataInput(args.data))
        ),
        published: typeof args.published === "boolean" ? args.published : true,
    });
    return createFields;
};

export const prepareMcpPortfolioUpdate = (
    current: PortfolioRawRow,
    rawFields: Record<string, unknown>
): { updateFields: Record<string, unknown>; finalRow: PortfolioRawRow } => {
    const fields = pickPortfolioMutationFields(rawFields);
    if (Object.hasOwn(fields, "job_field")) {
        fields.job_field = toPersistedPortfolioJobField(fields.job_field);
    }
    const hasDataPatch = Object.hasOwn(rawFields, "data");
    const currentData = getPortfolioDataInput(current.data);
    const mergedData = hasDataPatch
        ? mergePortfolioDataPatch(
              currentData,
              getPortfolioDataInput(rawFields.data)
          )
        : currentData;
    const changedRow = sanitizeContentField({
        ...fields,
        ...(hasDataPatch ? { data: mergedData } : {}),
    });
    const updateFields = {
        ...changedRow,
        published:
            typeof rawFields.published === "boolean"
                ? rawFields.published
                : current.published,
        data: withoutPortfolioReviewData(mergedData),
    };
    const finalRow = {
        ...current,
        ...updateFields,
    } as PortfolioRawRow;
    return { updateFields, finalRow };
};

// content field가 있으면 JSX 태그 내부 \[ \] escape 복원
function sanitizeContentField<T extends Record<string, unknown>>(fields: T): T {
    if (typeof fields.content === "string") {
        return { ...fields, content: unescapeJsxBrackets(fields.content) };
    }
    return fields;
}

// ─── 툴 핸들러 ────────────────────────────────────────────────────────────────

// 스키마 가이드 반환
export async function handleGetSchema(): Promise<unknown> {
    return {
        rules: [
            "slug must be lowercase, hyphen-separated, URL-safe (e.g. 'my-new-post')",
            "Portfolio creation defaults to Published; updates preserve visibility unless explicitly changed",
            "No delete tool exists — use update to revise content",
            "slug collision returns error code -32000 with 'slug 중복' message — pick a different slug",
            "For update_resume: always call get_resume first, then send the FULL section (emoji + showEmoji + entries) to avoid data loss",
            "content field is MDX (Markdown + JSX) — use the components below for rich embeds",
        ],
        content_components: {
            YouTube: '<YouTube id="VIDEO_ID" /> — YouTube embed',
            LaTeX: "$$E = mc^2$$ — KaTeX math block (double dollar signs)",
            Mermaid:
                "```mermaid\\ngraph LR; A-->B\\n``` — Mermaid diagram (fenced code block with lang=mermaid)",
        },
        tools: [
            "get_schema — returns this guide",
            "list_posts({ published?: bool, limit?: int })",
            "get_post({ slug: string })",
            "create_post({ slug*, title*, description?, pub_date?, category?, tags?, job_field?, thumbnail?, content?, published?, meta_title?, meta_description?, og_image? })",
            "update_post({ slug*, ...partial_fields })",
            "rename_post_slug({ current_slug*, new_slug* })",
            "list_portfolio_items({ limit?: int })",
            "get_portfolio_item({ slug: string })",
            "create_portfolio_item({ slug*, title*, description?, tags?, job_field?, thumbnail?, content?, data?, featured?, order_idx? })",
            "update_portfolio_item({ slug*, ...partial_fields })",
            "get_resume({ lang?: 'ko' | 'en' | 'ja' })",
            "update_resume({ lang?: 'ko' | 'en' | 'ja', data: Partial<Resume> })",
        ],
        posts: {
            slug: "unique, required",
            title: "required",
            description: "string",
            pub_date: "ISO-8601 string, defaults to now()",
            category: "string",
            tags: "string[]",
            job_field: "registered job field ID string",
            thumbnail: "URL string",
            content: "MDX string (Markdown + JSX components)",
            published: "boolean, default false",
            meta_title: "string (SEO)",
            meta_description: "string (SEO)",
            og_image: "URL string (SEO)",
        },
        portfolio_items: {
            slug: "unique, required",
            title: "required",
            description: "string",
            tags: "string[]",
            job_field: "registered job field ID string",
            thumbnail: "URL string",
            content: "MDX string (Markdown + JSX components)",
            featured: "boolean",
            order_idx: "integer",
            published: "boolean, default false",
            data: {
                _note: "JSONB — legacy fields are optional; v2 uses explicit caseStudyVersion: 2",
                startDate: "YYYY-MM-DD",
                endDate: "YYYY-MM-DD — omit if ongoing",
                goal: "string",
                role: "string",
                teamSize: "number",
                teamComposition: "string, max 180",
                projectType: "'work' | 'personal'",
                aiAgentAchievement: "boolean — resume PDF AI agent achievement",
                aiAgentStatus: "'implemented' | 'planned'",
                aiAgentSummary: "string, max 300 — resume PDF AI mention",
                accomplishments: "string[]",
                keywords: "string[]",
                github: "URL string",
                badges: [{ text: "string" }],
                jobField: "'web' | 'game' | ['web','game']",
                caseStudyVersion: "exact numeric 2",
                oneLinePitch: "string, max 180",
                engine: "string, max 80",
                platforms: "string[1..5]",
                ownership: "string[1..5]",
                outcomes: [
                    {
                        result: "string, max 180",
                        evidence: "optional string, max 240",
                    },
                ],
                gallery: [
                    {
                        type: "'image' | 'video'",
                        src: "relative same-origin or configured R2 HTTPS URL",
                        poster: "required for video, forbidden for image",
                        alt: "required nonempty string",
                        caption: "optional string",
                    },
                ],
                links: [
                    {
                        kind: "'demo' | 'play' | 'release' | 'source'",
                        url: "relative same-origin or HTTPS URL",
                        label: "string",
                    },
                ],
                devlogs: [{ title: "string", url: "relative or HTTPS URL" }],
                credits: [
                    { name: "string", role: "string", url: "optional URL" },
                ],
            },
            v2_content:
                "Exactly 2 or 3 ## sections. Game entries use 목표와 제약, 내 역할, 핵심 구현, 게임 효과; web entries use 배경과 목표, 담당 범위, 실행, 결과와 근거.",
            publication:
                "Portfolio creation defaults to Published; updates preserve visibility unless explicitly changed. Use the admin dashboard to explicitly unpublish an item.",
        },
        resume_data: {
            _note: "Single Korean resume row only ('ko'). data column is a Resume object.",
            basics: {
                name: "string",
                label: "string",
                email: "string",
                phone: "string",
                summary: "string",
                image: "URL",
                imageStyle: "'rounded' | 'squared' | 'standard'",
                url: "URL",
                location: { city: "string", region: "string" },
                profiles: [
                    { network: "string", username: "string", url: "string" },
                ],
            },
            sections_structure:
                "Every section except basics uses { emoji: string, showEmoji: boolean, entries: T[] }",
            available_sections: [
                "work",
                "education",
                "skills",
                "projects",
                "awards",
                "certificates",
                "languages",
            ],
            entry_types: {
                work: {
                    name: "string",
                    position: "string",
                    startDate: "YYYY-MM-DD",
                    endDate: "YYYY-MM-DD (omit if current)",
                    summary: "string",
                    highlights: "string[]",
                    location: "string",
                    jobField: "string | string[]",
                },
                education: {
                    institution: "string",
                    area: "string",
                    studyType: "string",
                    startDate: "YYYY-MM-DD",
                    endDate: "YYYY-MM-DD",
                    gpa: "number",
                    gpaMax: "4 | 4.5",
                    hideGpa:
                        "boolean (true = keep GPA as data, hide on public resume)",
                },
                skills: {
                    name: "string",
                    level: "string",
                    keywords: "string[]",
                },
                projects: {
                    name: "string",
                    description: "string",
                    highlights: "string[]",
                    keywords: "string[]",
                    startDate: "YYYY-MM-DD",
                    endDate: "YYYY-MM-DD",
                    url: "string",
                    jobField: "string | string[]",
                },
                awards: {
                    title: "string",
                    date: "YYYY-MM-DD",
                    awarder: "string",
                    summary: "string",
                    image: "URL",
                },
                certificates: {
                    name: "string",
                    date: "YYYY-MM-DD",
                    issuer: "string",
                    url: "string",
                },
                languages: { language: "string", fluency: "string" },
            },
        },
    };
}

function isValidPostSlug(slug: string): boolean {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

// posts 목록 조회
export async function handleListPosts(args: {
    published?: boolean;
    limit?: number;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleListPosts] serverClient 없음");

    let query = serverClient
        .from("posts")
        .select(
            "id, slug, title, description, pub_date, category, tags, job_field, published, created_at"
        )
        .order("pub_date", { ascending: false });

    if (args.published !== undefined) {
        query = query.eq("published", args.published);
    }
    if (args.limit) {
        query = query.limit(args.limit);
    }

    const { data, error } = await query;
    if (error) throw new Error(`[mcp-tools::handleListPosts] ${error.message}`);
    return data;
}

// post 단건 조회
export async function handleGetPost(args: { slug: string }): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleGetPost] serverClient 없음");

    const { data, error } = await serverClient
        .from("posts")
        .select("*")
        .eq("slug", args.slug)
        .single();

    if (error) throw new Error(`[mcp-tools::handleGetPost] ${error.message}`);
    return data;
}

// post 생성
export async function handleCreatePost(
    args: Record<string, unknown>
): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleCreatePost] serverClient 없음");

    if (!args.slug || !args.title) {
        throw new Error("[mcp-tools::handleCreatePost] slug, title 필수");
    }

    const { data, error } = await serverClient
        .from("posts")
        .insert(sanitizeContentField(args))
        .select("id, slug")
        .single();

    if (error) {
        if (error.code === "23505") {
            throw new Error(
                `[mcp-tools::handleCreatePost] slug 중복: ${args.slug}`
            );
        }
        throw new Error(`[mcp-tools::handleCreatePost] ${error.message}`);
    }
    await revalidateMcpPost(String(args.slug));
    return data;
}

// post 수정
export async function handleUpdatePost(args: {
    slug: string;
    [key: string]: unknown;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleUpdatePost] serverClient 없음");

    const { slug, ...fields } = args;

    const { data: current } = await serverClient
        .from("posts")
        .select("*")
        .eq("slug", slug)
        .single();

    if (!current)
        throw new Error(`[mcp-tools::handleUpdatePost] slug 없음: ${slug}`);

    const { data, error } = await serverClient
        .from("posts")
        .update(sanitizeContentField(fields))
        .eq("slug", slug)
        .select("id, slug")
        .single();

    if (error)
        throw new Error(`[mcp-tools::handleUpdatePost] ${error.message}`);

    await revalidateMcpPost(slug);

    return data;
}

// post slug 변경
export async function handleRenamePostSlug(args: {
    current_slug: string;
    new_slug: string;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleRenamePostSlug] serverClient 없음");

    const currentSlug = args.current_slug;
    const newSlug = args.new_slug;

    if (!currentSlug || !newSlug) {
        throw new Error(
            "[mcp-tools::handleRenamePostSlug] current_slug, new_slug 필수"
        );
    }

    if (!isValidPostSlug(newSlug)) {
        throw new Error(
            `[mcp-tools::handleRenamePostSlug] 유효하지 않은 slug: ${newSlug}`
        );
    }

    const { data: current, error: currentError } = await serverClient
        .from("posts")
        .select("id, slug")
        .eq("slug", currentSlug)
        .single();

    if (currentError || !current) {
        throw new Error(
            `[mcp-tools::handleRenamePostSlug] current_slug 없음: ${currentSlug}`
        );
    }

    if (currentSlug === newSlug) {
        return current;
    }

    const { data: existing } = await serverClient
        .from("posts")
        .select("id, slug")
        .eq("slug", newSlug)
        .maybeSingle();

    if (existing) {
        throw new Error(
            `[mcp-tools::handleRenamePostSlug] new_slug 중복: ${newSlug}`
        );
    }

    const { data, error } = await serverClient
        .from("posts")
        .update({ slug: newSlug })
        .eq("slug", currentSlug)
        .select("id, slug")
        .single();

    if (error) {
        if (error.code === "23505") {
            throw new Error(
                `[mcp-tools::handleRenamePostSlug] new_slug 중복: ${newSlug}`
            );
        }
        throw new Error(`[mcp-tools::handleRenamePostSlug] ${error.message}`);
    }

    await Promise.all([
        revalidateMcpPost(currentSlug),
        revalidateMcpPost(newSlug),
    ]);

    return data;
}

// portfolio_items 목록 조회
export async function handleListPortfolioItems(args: {
    limit?: number;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error(
            "[mcp-tools::handleListPortfolioItems] serverClient 없음"
        );

    let query = serverClient
        .from("portfolio_items")
        .select(
            "id, slug, title, description, tags, job_field, featured, order_idx, published"
        )
        .order("order_idx", { ascending: true });

    if (args.limit) {
        query = query.limit(args.limit);
    }

    const { data, error } = await query;
    if (error)
        throw new Error(
            `[mcp-tools::handleListPortfolioItems] ${error.message}`
        );
    return data;
}

// portfolio_item 단건 조회
export async function handleGetPortfolioItem(args: {
    slug: string;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error(
            "[mcp-tools::handleGetPortfolioItem] serverClient 없음"
        );

    const { data, error } = await serverClient
        .from("portfolio_items")
        .select("*")
        .eq("slug", args.slug)
        .single();

    if (error)
        throw new Error(`[mcp-tools::handleGetPortfolioItem] ${error.message}`);
    return data;
}

// portfolio_item 생성
export async function handleCreatePortfolioItem(
    args: Record<string, unknown>
): Promise<unknown> {
    if (!serverClient)
        throw new Error(
            "[mcp-tools::handleCreatePortfolioItem] serverClient 없음"
        );

    if (!args.slug || !args.title) {
        throw new Error(
            "[mcp-tools::handleCreatePortfolioItem] slug, title 필수"
        );
    }

    const createFields = prepareMcpPortfolioCreate(args);

    const { data, error } = await serverClient
        .from("portfolio_items")
        .insert(createFields)
        .select("id, slug")
        .single();

    if (error) {
        if (error.code === "23505") {
            throw new Error(
                `[mcp-tools::handleCreatePortfolioItem] slug 중복: ${args.slug}`
            );
        }
        throw new Error(
            `[mcp-tools::handleCreatePortfolioItem] ${error.message}`
        );
    }
    await revalidateMcpPortfolio(String(args.slug));
    return data;
}

// portfolio_item 수정
export async function handleUpdatePortfolioItem(args: {
    slug: string;
    [key: string]: unknown;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error(
            "[mcp-tools::handleUpdatePortfolioItem] serverClient 없음"
        );

    const { slug, ...rawFields } = args;

    const { data: current, error: currentError } = await serverClient
        .from("portfolio_items")
        .select("*")
        .eq("slug", slug)
        .single();

    if (currentError || !current)
        throw new Error(
            `[mcp-tools::handleUpdatePortfolioItem] ${currentError?.message ?? `slug 없음: ${slug}`}`
        );

    const { updateFields } = prepareMcpPortfolioUpdate(
        current as PortfolioRawRow,
        rawFields
    );

    const { data, error } = await serverClient
        .from("portfolio_items")
        .update(updateFields)
        .eq("slug", slug)
        .select("id, slug")
        .single();

    if (error)
        throw new Error(
            `[mcp-tools::handleUpdatePortfolioItem] ${error.message}`
        );

    await revalidateMcpPortfolio(slug);

    return data;
}

// 이력서 조회
async function getResumeInLocale(args: { lang?: string }): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleGetResume] serverClient 없음");

    const lang = args.lang ?? getContentLocale();
    if (!isLocale(lang)) {
        throw new Error("[mcp-tools::handleGetResume] 지원하지 않는 언어");
    }

    const { data, error } = await serverClient
        .from("resume_data")
        .select("id, lang, data, published, updated_at")
        .eq("lang", lang)
        .single();

    if (error) throw new Error(`[mcp-tools::handleGetResume] ${error.message}`);
    return data;
}

// 이력서 수정
async function updateResumeInLocale(args: {
    lang?: string;
    data: Partial<Resume>;
    published?: boolean;
}): Promise<unknown> {
    if (!serverClient)
        throw new Error("[mcp-tools::handleUpdateResume] serverClient 없음");

    const lang = args.lang ?? getContentLocale();
    if (!isLocale(lang)) {
        throw new Error("[mcp-tools::handleUpdateResume] 지원하지 않는 언어");
    }

    const { data: current } = await serverClient
        .from("resume_data")
        .select("*")
        .eq("lang", lang)
        .single();

    // 섹션별 deep-merge: 기존 data + args.data
    const merged = { ...((current?.data ?? {}) as object), ...args.data };

    const { data: updated, error } = await serverClient
        .from("resume_data")
        .upsert(
            {
                lang,
                data: merged,
                published: args.published ?? current?.published ?? true,
                updated_at: new Date().toISOString(),
            },
            { onConflict: "lang" }
        )
        .select("id, lang")
        .single();

    if (error)
        throw new Error(`[mcp-tools::handleUpdateResume] ${error.message}`);

    await revalidateMcpResume();

    return updated;
}

function requireApplicationPermission(
    permissions: AgentTokenPermissions | null | undefined,
    profileId: string,
    action: string
): void {
    if (permissions == null) return;
    if (
        !permissions.applicationProfileIds?.includes(profileId) ||
        !permissions.actions?.includes(action)
    ) {
        throw new Error(
            "[mcp-tools::requireApplicationPermission] 지원 프로필 권한 없음"
        );
    }
}

async function handleGetApplicationProfile(
    args: { id: string },
    permissions: AgentTokenPermissions | null | undefined
): Promise<unknown> {
    requireApplicationPermission(permissions, args.id, "application:read");
    const profile = await getApplicationProfileForAdmin(args.id);
    if (!profile)
        throw new Error(
            "[mcp-tools::handleGetApplicationProfile] 지원 프로필 없음"
        );
    return {
        id: profile.id,
        name: profile.name,
        parent_job_field: profile.parent_job_field,
        job_description: profile.job_description,
        version: profile.version,
        base_snapshot: profile.base_snapshot,
        overrides: profile.overrides,
    };
}

async function handleSaveApplicationDraft(
    args: {
        id: string;
        expected_version: number;
        overrides: ApplicationProfileOverrides;
    },
    permissions: AgentTokenPermissions | null | undefined
): Promise<unknown> {
    requireApplicationPermission(permissions, args.id, "application:draft");
    if (!serverClient)
        throw new Error(
            "[mcp-tools::handleSaveApplicationDraft] serverClient 없음"
        );
    if (!Number.isInteger(args.expected_version) || args.expected_version < 1) {
        throw new Error(
            "[mcp-tools::handleSaveApplicationDraft] expected_version 필요"
        );
    }
    const { data, error } = await serverClient
        .from("application_profiles")
        .update({
            overrides: args.overrides,
            version: args.expected_version + 1,
            updated_at: new Date().toISOString(),
        })
        .eq("id", args.id)
        .eq("version", args.expected_version)
        .select("id, version")
        .maybeSingle();
    if (error)
        throw new Error(
            `[mcp-tools::handleSaveApplicationDraft] ${error.message}`
        );
    if (!data)
        throw new Error("[mcp-tools::handleSaveApplicationDraft] version 충돌");
    return data;
}

// ─── 툴 정의 (MCP tool schema) ────────────────────────────────────────────────

const PORTFOLIO_DATA_INPUT_SCHEMA = {
    type: "object",
    description:
        "caseStudyVersion 2 uses the documented case-study keys; unknown forward-compatible keys are preserved",
    properties: {
        startDate: { type: ["string", "null"] },
        endDate: { type: ["string", "null"] },
        goal: { type: ["string", "null"] },
        role: { type: ["string", "null"] },
        teamSize: { type: ["number", "null"] },
        teamComposition: { type: ["string", "null"], maxLength: 180 },
        projectType: {
            type: ["string", "null"],
            enum: ["work", "personal", null],
        },
        aiAgentAchievement: { type: ["boolean", "null"] },
        aiAgentStatus: {
            type: ["string", "null"],
            enum: ["implemented", "planned", null],
        },
        aiAgentSummary: { type: ["string", "null"], maxLength: 300 },
        github: { type: ["string", "null"] },
        liveUrl: { type: ["string", "null"] },
        accomplishments: {
            type: ["array", "null"],
            items: { type: "string" },
        },
        jobField: {
            oneOf: [
                { type: "string" },
                { type: "array", items: { type: "string" } },
                { type: "null" },
            ],
        },
        caseStudyVersion: { type: ["number", "null"], enum: [2, null] },
        oneLinePitch: { type: ["string", "null"], maxLength: 180 },
        engine: { type: ["string", "null"], maxLength: 80 },
        platforms: {
            type: ["array", "null"],
            maxItems: 5,
            items: { type: "string", maxLength: 80 },
        },
        ownership: {
            type: ["array", "null"],
            maxItems: 5,
            items: { type: "string", maxLength: 160 },
        },
        outcomes: {
            type: ["array", "null"],
            maxItems: 3,
            items: {
                type: "object",
                properties: {
                    result: { type: "string", maxLength: 180 },
                    evidence: { type: "string", maxLength: 240 },
                },
                required: ["result"],
            },
        },
        gallery: {
            type: ["array", "null"],
            maxItems: 8,
            items: {
                oneOf: [
                    {
                        type: "object",
                        properties: {
                            type: { const: "image" },
                            src: { type: "string" },
                            alt: { type: "string", minLength: 1 },
                            caption: { type: "string", maxLength: 240 },
                        },
                        required: ["type", "src", "alt"],
                    },
                    {
                        type: "object",
                        properties: {
                            type: { const: "video" },
                            src: { type: "string" },
                            poster: { type: "string" },
                            alt: { type: "string", minLength: 1 },
                            caption: { type: "string", maxLength: 240 },
                        },
                        required: ["type", "src", "poster", "alt"],
                    },
                ],
            },
        },
        links: {
            type: ["array", "null"],
            maxItems: 4,
            items: {
                type: "object",
                properties: {
                    kind: {
                        type: "string",
                        enum: ["demo", "play", "release", "source"],
                    },
                    url: { type: "string" },
                    label: { type: "string", maxLength: 80 },
                },
                required: ["kind", "url", "label"],
            },
        },
        devlogs: {
            type: ["array", "null"],
            maxItems: 5,
            items: {
                type: "object",
                properties: {
                    title: { type: "string", maxLength: 180 },
                    url: { type: "string" },
                },
                required: ["title", "url"],
            },
        },
        credits: {
            type: ["array", "null"],
            maxItems: 20,
            items: {
                type: "object",
                properties: {
                    name: { type: "string", maxLength: 120 },
                    role: { type: "string", maxLength: 160 },
                    url: { type: "string" },
                },
                required: ["name", "role"],
            },
        },
    },
    additionalProperties: true,
} as const;

const BASE_MCP_TOOLS = [
    {
        name: "get_schema",
        description: "AI 에이전트용 데이터 스키마 가이드 반환",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "list_posts",
        description: "포스트 목록 조회",
        inputSchema: {
            type: "object",
            properties: {
                published: { type: "boolean", description: "발행 여부 필터" },
                limit: { type: "integer", description: "최대 반환 수" },
            },
        },
    },
    {
        name: "get_post",
        description: "슬러그로 포스트 단건 조회",
        inputSchema: {
            type: "object",
            properties: { slug: { type: "string" } },
            required: ["slug"],
        },
    },
    {
        name: "create_post",
        description: "새 포스트 생성 (slug, title 필수)",
        inputSchema: {
            type: "object",
            properties: {
                slug: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                content: { type: "string" },
                pub_date: { type: "string", description: "ISO-8601 string" },
                category: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
                job_field: { type: "string" },
                thumbnail: { type: "string" },
                meta_title: { type: "string" },
                meta_description: { type: "string" },
                og_image: { type: "string" },
            },
            required: ["slug", "title"],
        },
    },
    {
        name: "update_post",
        description: "포스트 부분 수정 (스냅샷 자동 저장)",
        inputSchema: {
            type: "object",
            properties: {
                slug: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                content: { type: "string" },
                pub_date: { type: "string", description: "ISO-8601 string" },
                category: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
                job_field: { type: "string" },
                thumbnail: { type: "string" },
                meta_title: { type: "string" },
                meta_description: { type: "string" },
                og_image: { type: "string" },
            },
            required: ["slug"],
        },
    },
    {
        name: "rename_post_slug",
        description: "포스트 slug 변경 (기존 row 유지, slug 충돌 시 실패)",
        inputSchema: {
            type: "object",
            properties: {
                current_slug: { type: "string" },
                new_slug: { type: "string" },
            },
            required: ["current_slug", "new_slug"],
        },
    },
    {
        name: "list_portfolio_items",
        description: "포트폴리오 목록 조회",
        inputSchema: {
            type: "object",
            properties: {
                limit: { type: "integer", description: "최대 반환 수" },
            },
        },
    },
    {
        name: "get_portfolio_item",
        description: "슬러그로 포트폴리오 항목 단건 조회",
        inputSchema: {
            type: "object",
            properties: { slug: { type: "string" } },
            required: ["slug"],
        },
    },
    {
        name: "create_portfolio_item",
        description: "새 포트폴리오 항목 생성 (slug, title 필수)",
        inputSchema: {
            type: "object",
            properties: {
                slug: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                content: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
                job_field: { type: "string" },
                thumbnail: { type: "string" },
                featured: { type: "boolean" },
                order_idx: { type: "integer" },
                published: { type: "boolean" },
                data: PORTFOLIO_DATA_INPUT_SCHEMA,
            },
            required: ["slug", "title"],
        },
    },
    {
        name: "update_portfolio_item",
        description:
            "포트폴리오 항목 부분 수정. omitted data key는 유지, non-null은 shallow replace, known null은 삭제",
        inputSchema: {
            type: "object",
            properties: {
                slug: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                content: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
                job_field: { type: "string" },
                thumbnail: { type: "string" },
                featured: { type: "boolean" },
                order_idx: { type: "integer" },
                published: { type: "boolean" },
                data: PORTFOLIO_DATA_INPUT_SCHEMA,
            },
            required: ["slug"],
        },
    },
    {
        name: "get_resume",
        description: "이력서 조회",
        inputSchema: {
            type: "object",
            properties: {
                lang: { type: "string", enum: ["ko", "en", "ja"] },
            },
        },
    },
    {
        name: "update_resume",
        description: "이력서 섹션별 deep-merge 업데이트 (스냅샷 자동 저장)",
        inputSchema: {
            type: "object",
            properties: {
                lang: { type: "string", enum: ["ko", "en", "ja"] },
                data: {
                    type: "object",
                    description: "Resume 객체 (부분 업데이트 가능)",
                },
            },
            required: ["data"],
        },
    },
    {
        name: "get_application_profile",
        description:
            "권한이 부여된 JD 지원 프로필의 기준본과 초안 수정사항 조회",
        inputSchema: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
        },
    },
    {
        name: "save_application_draft",
        description:
            "JD 지원 프로필의 초안 수정사항 저장. 공개 상태와 원본 콘텐츠는 변경 불가",
        inputSchema: {
            type: "object",
            properties: {
                id: { type: "string" },
                expected_version: { type: "integer" },
                overrides: { type: "object" },
            },
            required: ["id", "expected_version", "overrides"],
        },
    },
] as const;

// 툴 이름 → 핸들러 디스패치
async function dispatchToolInLocale(
    name: string,
    args: Record<string, unknown>,
    permissions: AgentTokenPermissions | null = null
): Promise<unknown> {
    if (
        permissions &&
        !name.startsWith("get_application_") &&
        name !== "save_application_draft"
    ) {
        throw new Error(
            "[mcp-tools::dispatchTool] 제한 토큰으로 허용되지 않은 도구"
        );
    }
    switch (name) {
        case "get_about": {
            if (!serverClient) throw new Error("DB unavailable");
            const { data, error } = await serverClient
                .from("about_data")
                .select("*")
                .limit(1)
                .maybeSingle();
            if (error) throw new Error("About read failed");
            return data;
        }
        case "update_about": {
            if (
                !serverClient ||
                !args.data ||
                typeof args.data !== "object" ||
                Array.isArray(args.data)
            )
                throw new Error("Invalid About data");
            const { data: row, error: readError } = await serverClient
                .from("about_data")
                .select("id, data, published")
                .limit(2)
                .maybeSingle();
            if (readError) throw new Error("About read failed");
            const payload = {
                data: { ...((row?.data ?? {}) as object), ...args.data },
                published:
                    typeof args.published === "boolean"
                        ? args.published
                        : (row?.published ?? true),
            };
            const result = row
                ? await serverClient
                      .from("about_data")
                      .update(payload)
                      .eq("id", row.id)
                : await insertAboutDocument(payload);
            if (result.error) throw new Error("About save failed");
            revalidatePath("/", "layout");
            const { revalidateTag } = await import("next/cache");
            revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
            return { success: true };
        }
        case "get_site_content": {
            const { data, error } = await serverClient!
                .from("site_config")
                .select("key, value");
            if (error) throw new Error("Config read failed");
            return data;
        }
        case "update_site_content": {
            const allowed = new Set([
                "header_name",
                "site_name",
                "seo_config",
                "job_fields",
                "navigation_config",
                "footer_config",
            ]);
            if (
                !args.values ||
                typeof args.values !== "object" ||
                Array.isArray(args.values)
            )
                throw new Error("Invalid config values");
            const rows = Object.entries(args.values).map(([key, value]) => {
                if (!allowed.has(key))
                    throw new Error("Unsupported content key");
                return { key, value };
            });
            const { error } = await serverClient!
                .from("site_config")
                .upsert(rows, { onConflict: "key" });
            if (error) throw new Error("Config save failed");
            revalidatePath("/", "layout");
            const { revalidateTag } = await import("next/cache");
            revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
            return { success: true };
        }
        case "copy_language_variant": {
            if (!isVariantKind(args.kind))
                throw new Error("Unsupported content kind");
            const [source, target] = validateVariantLocales(
                args.source_lang,
                getContentLocale()
            );
            const result = await copyContentVariant(
                args.kind,
                source,
                target,
                typeof args.slug === "string" ? args.slug : undefined
            );
            revalidatePath("/", "layout");
            const { revalidateTag } = await import("next/cache");
            revalidateTag(PUBLIC_CONTENT_CACHE_TAG, "max");
            return result;
        }
        case "get_schema":
            return handleGetSchema();
        case "list_posts":
            return handleListPosts(
                args as { published?: boolean; limit?: number }
            );
        case "get_post":
            return handleGetPost(args as { slug: string });
        case "create_post":
            return handleCreatePost(args);
        case "update_post":
            return handleUpdatePost(args as { slug: string });
        case "rename_post_slug":
            return handleRenamePostSlug(
                args as { current_slug: string; new_slug: string }
            );
        case "list_portfolio_items":
            return handleListPortfolioItems(args as { limit?: number });
        case "get_portfolio_item":
            return handleGetPortfolioItem(args as { slug: string });
        case "create_portfolio_item":
            return handleCreatePortfolioItem(args);
        case "update_portfolio_item":
            return handleUpdatePortfolioItem(args as { slug: string });
        case "get_resume":
            return handleGetResume(args as { lang?: string });
        case "update_resume":
            return handleUpdateResume(
                args as { lang?: string; data: Partial<Resume> }
            );
        case "get_application_profile":
            return handleGetApplicationProfile(
                args as { id: string },
                permissions
            );
        case "save_application_draft":
            return handleSaveApplicationDraft(
                args as {
                    id: string;
                    expected_version: number;
                    overrides: ApplicationProfileOverrides;
                },
                permissions
            );
        default:
            throw new Error(`[mcp-tools::dispatchTool] 알 수 없는 툴: ${name}`);
    }
}

const LANGUAGE_MCP_TOOLS = [
    {
        name: "get_about",
        description: "선택 언어 자기소개 조회",
        inputSchema: { type: "object", properties: {} },
    },
    {
        name: "update_about",
        description: "선택 언어 자기소개 수정",
        inputSchema: {
            type: "object",
            properties: {
                data: { type: "object" },
                published: { type: "boolean" },
            },
            required: ["data"],
        },
    },
    {
        name: "get_site_content",
        description: "선택 언어 사이트 문구 조회",
        inputSchema: { type: "object", properties: {} },
    },
    {
        name: "update_site_content",
        description: "선택 언어 사이트 문구 수정",
        inputSchema: {
            type: "object",
            properties: { values: { type: "object" } },
            required: ["values"],
        },
    },
    {
        name: "copy_language_variant",
        description: "다른 언어의 원본을 비공개 사본으로 복사",
        inputSchema: {
            type: "object",
            properties: {
                kind: {
                    type: "string",
                    enum: [
                        "resume",
                        "about",
                        "portfolio",
                        "post",
                        "book",
                        "application",
                    ],
                },
                source_lang: { type: "string", enum: ["ko", "en", "ja"] },
                slug: { type: "string" },
            },
            required: ["kind", "source_lang", "lang"],
        },
    },
] as const;

export const MCP_TOOLS = [...BASE_MCP_TOOLS, ...LANGUAGE_MCP_TOOLS].map(
    (tool) => ({
        ...tool,
        inputSchema: {
            ...tool.inputSchema,
            properties: {
                ...tool.inputSchema.properties,
                ...(tool.name === "update_resume"
                    ? { published: { type: "boolean" } }
                    : {}),
                lang: {
                    type: "string",
                    enum: ["ko", "en", "ja"],
                    description: "콘텐츠 언어, 생략 시 ko",
                },
            },
        },
    })
);

// 도구 호출 전체의 콘텐츠 언어 격리
export async function dispatchTool(
    name: string,
    args: Record<string, unknown>,
    permissions: AgentTokenPermissions | null = null
): Promise<unknown> {
    const lang = args.lang ?? "ko";
    if (!isLocale(lang)) throw new Error("Unsupported locale");
    const { lang: _lang, ...fields } = args;
    return withContentLocale(lang, () =>
        dispatchToolInLocale(name, fields, permissions)
    );
}

// 직접 호출에서도 명시한 언어의 저장 범위 유지
export async function handleGetResume(
    ...args: Parameters<typeof getResumeInLocale>
) {
    const locale = args[0].lang ?? getContentLocale();
    if (!isLocale(locale)) throw new Error("Unsupported locale");
    return withContentLocale(locale, () => getResumeInLocale(...args));
}
export async function handleUpdateResume(
    ...args: Parameters<typeof updateResumeInLocale>
) {
    const locale = args[0].lang ?? getContentLocale();
    if (!isLocale(locale)) throw new Error("Unsupported locale");
    return withContentLocale(locale, () => updateResumeInLocale(...args));
}
