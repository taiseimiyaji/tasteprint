import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useRouterState, useBlocker } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  CircleHelp,
  Code2,
  Fingerprint,
  LoaderCircle,
  Monitor,
  Palette,
  PanelRightClose,
  RotateCcw,
  Smartphone,
  Sparkles,
  Tablet,
  X,
} from "lucide-react";
import { configurationDiff, affectedScreens } from "../domain/library";
import { LibraryEditor } from "./components/LibraryEditor";
import { EditorActions } from "./components/EditorActions";
import { FoundationEditor } from "./components/FoundationEditor";
import {
  foundationRequest as requestFoundation,
  parseRevision,
  type Revision,
  type Candidate,
} from "./foundation-api";
import { projectMarkdown } from "../domain/project-export";
import { References } from "./components/References";
import { PreviewFrame } from "./components/PreviewFrame";
import { ReviewPanel } from "./components/ReviewPanel";
import { initialState, type WorkspaceState } from "./state";
import { parseWorkspaceDraft, parseOverviewDraft } from "./draft-shapes";
import type { SavedReference } from "../domain/reference";
import {
  selectionSchema,
  analysisSchema,
  findingSchema,
} from "../domain/reference";
import { principleSchema } from "../domain/projects";
import { z } from "zod";
import { profile, type Design } from "../domain/design";

import { steps } from "./navigation";
import { useStoredDraft, DraftReadRecovery } from "./draft-storage";
import { useDraftWriteExitGuard } from "./draft-navigation";
type ReferenceAdoptionAttempt = {
  referenceId: string;
  version: number;
  index: number;
  baseRevision: number;
  designSignature: string;
  policySignature: string;
};
type ReferenceAdoptionReceipt = {
  revision: Revision;
  reference: SavedReference | null;
};
const tabs = [
  "Colors",
  "Typography",
  "Spacing",
  "Radius",
  "Borders",
  "Shadows",
  "Motion",
  "Breakpoints",
];

function Pill({ children }: { children: ReactNode }) {
  return <span className="pill">{children}</span>;
}

import { Link, useScope, draftKey, jsonRequest } from "./scope";
import { ExportHistory } from "./projects";
import {
  commitProjectRevision,
  commitConversation,
  commitReferenceReply,
} from "./query-cache";
import type { Conversation } from "../domain/projects";
export function Workspace({
  initial,
  projectName,
  archived,
}: {
  initial: Revision;
  projectName: string;
  archived: boolean;
}) {
  const scope = useScope();
  const queryClient = useQueryClient();
  const foundationRequest = <T,>(path: string, body?: unknown) =>
    requestFoundation<T>(path, body, `${scope.api}/foundation`);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const current =
    steps.find((s) => s.id === path.split("/").at(-1)) || steps[2];
  const [workspaceDraft, setWorkspaceDraft, draftError, draftRecovery] =
    useStoredDraft(
      draftKey(scope.id),
      {
        state: {
          ...initialState,
          references: [],
          design: initial.design,
          answers: initial.snapshot?.taste.answers ?? {},
        },
        baseRevision: initial.revision,
      },
      (stored) => parseWorkspaceDraft(stored, initial.revision),
      (draft) => ({ ...draft.state, baseRevision: draft.baseRevision }),
    );
  const state = workspaceDraft.state,
    draftBase = workspaceDraft.baseRevision;
  const setState = (update: SetStateAction<WorkspaceState>) =>
    setWorkspaceDraft((d) => ({
      ...d,
      state: typeof update === "function" ? update(d.state) : update,
    }));
  const setDraftBase = (baseRevision: number) =>
    setWorkspaceDraft((d) => ({ ...d, baseRevision }));
  const [history, setHistory] = useState<Design[]>([]);
  const [newReferenceUrl, setNewReferenceUrl] = useState("");
  const [saved, setSaved] = useState<Revision | null>(initial);
  const dirty =
    !!saved && JSON.stringify(saved.design) !== JSON.stringify(state.design);
  const unpersistedDesign = dirty && draftRecovery.writeFailed;
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [foundationError, setFoundationError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setBusy] = useState(false);
  const [reviewApplying, setReviewApplying] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const policyWriting = useRef(false);
  const [policyAttempt, setPolicyAttempt] =
    useState<ReferenceAdoptionAttempt>();
  const [policyNotice, setPolicyNotice] = useState("");
  const [navigationNotice, setNavigationNotice] = useState("");
  const [policyReadError, setPolicyReadError] = useState("");
  const workspaceMounted = useRef(true);
  useEffect(() => {
    workspaceMounted.current = true;
    return () => {
      workspaceMounted.current = false;
    };
  }, []);
  const policyNavigation = useBlocker({
    shouldBlockFn: ({ next }) =>
      policyWriting.current ||
      ((unpersistedDesign || !!newReferenceUrl) &&
        !steps.some((step) => next.pathname === `${scope.route}/${step.id}`)),
    withResolver: true,
    enableBeforeUnload: policySaving || unpersistedDesign || !!newReferenceUrl,
  });
  useEffect(() => {
    if (policyNavigation.status === "blocked") {
      policyNavigation.reset();
      if (policyWriting.current)
        setPolicyNotice("方針の保存が完了してから移動してください。");
      else
        setNavigationNotice(
          newReferenceUrl
            ? "未送信の参考URLを保持するため、移動を中止しました。Inspirationで参考を追加するか入力を消してください。"
            : "下書きを保存できなかったため、移動を中止しました。入力はこの画面に保持しています。",
        );
    }
  }, [policyNavigation.status]);
  useEffect(() => {
    if (!unpersistedDesign && !newReferenceUrl) setNavigationNotice("");
  }, [unpersistedDesign, newReferenceUrl]);
  const foundationReadVersion = useRef(0);
  const historyReadVersion = useRef(0);
  const busy =
    saving ||
    historyLoading ||
    reviewApplying ||
    policySaving ||
    draftRecovery.blocked;
  const [validInput, setValidInput] = useState(true);
  const [editorVersion, setEditorVersion] = useState(0);
  const [candidateIndex, setCandidateIndex] = useState(0);
  useEffect(() => {
    // Let a pending local update finish before accepting a newer external read.
    // Keep its draft and base so the existing stale guard protects the input.
    if (saving || reviewApplying || initial.revision <= (saved?.revision ?? 0))
      return;
    const current = parseRevision(initial);
    foundationReadVersion.current++;
    setSaved(current);
    setRevisions((history) =>
      history.some((r) => r.revision === current.revision)
        ? history
        : [...history, current].sort((a, b) => a.revision - b.revision),
    );
  }, [initial, saved?.revision, saving, reviewApplying]);
  useEffect(() => {
    let active = true;
    const readVersion = foundationReadVersion.current;
    foundationRequest<{ current: Revision | null; history: Revision[] }>("/")
      .then(async (data) => {
        const current =
          data.current ??
          (await foundationRequest<Revision>("/initialize", {
            design: initial.design,
            dna: profile(initial.snapshot?.taste.answers ?? {}),
          }));
        // Reads begun before or during an update cannot replace its result.
        if (!active || readVersion !== foundationReadVersion.current) return;
        setSaved(parseRevision(current));
        setRevisions(data.history.length ? data.history : [current]);
        setHistoryError("");
        // Drafts are scoped and intentionally retained until the user saves or discards.
        setFoundationError("");
      })
      .catch((e) => {
        if (active && readVersion === foundationReadVersion.current)
          setFoundationError(
            `${e.message} ページを再読み込みして再試行してください。`,
          );
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function refreshHistory() {
    const version = ++historyReadVersion.current;
    try {
      const data = await foundationRequest<{ history: Revision[] }>("/");
      if (!workspaceMounted.current || version !== historyReadVersion.current)
        return;
      setRevisions((previous) =>
        [
          ...new Map(
            [...previous, ...data.history].map((r) => [r.revision, r]),
          ).values(),
        ].sort((a, b) => a.revision - b.revision),
      );
      setHistoryError("");
    } catch {
      if (!workspaceMounted.current || version !== historyReadVersion.current)
        return;
      setHistoryError("設計は保存済みですが、履歴を更新できませんでした。");
    }
  }
  async function commit(path: string, body: unknown) {
    let committed = false;
    foundationReadVersion.current++;
    setBusy(true);
    setFoundationError("");
    try {
      const result = parseRevision(
        await foundationRequest<Revision>(
          path,
          path === "/save"
            ? {
                ...(body as object),
                baseRevision: draftBase,
                dna: profile(saved?.snapshot?.taste.answers ?? state.answers),
              }
            : body,
        ),
      );
      foundationReadVersion.current++;
      // A newer Foundation read may have completed while this save reply was
      // delayed. Keep Export pinned to the newest revision already observed.
      setSaved((previous) =>
        previous && previous.revision > result.revision ? previous : result,
      );
      setDraftBase(result.revision);
      setState((s) => ({ ...s, design: result.design }));
      resetDraftContext();
      setRevisions((history) =>
        history.some((r) => r.revision === result.revision)
          ? history
          : [...history, result],
      );
      setFoundationError("");
      setNotice("設計を保存しました");
      await commitProjectRevision(queryClient, scope.id, result);
      void queryClient.invalidateQueries({ queryKey: ["project", scope.id] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      committed = true;
    } catch (e) {
      setFoundationError(e instanceof Error ? e.message : "保存に失敗しました");
      if ((e as { status?: number }).status === 409) {
        try {
          const latest = await foundationRequest<{
            current: Revision;
            history: Revision[];
          }>("/");
          setSaved(parseRevision(latest.current));
          setRevisions(latest.history);
        } catch {
          setFoundationError(
            "最新の版を取得できません。入力を残したままページを再読み込みしてください。",
          );
        }
      }
    } finally {
      foundationReadVersion.current++;
      setBusy(false);
    }
    // The accepted revision is usable while its supplementary history is read.
    // This read must not retain or release a later write's saving lock.
    if (committed) await refreshHistory();
  }
  const [tab, setTab] = useState("Colors");
  const [screen, setScreen] = useState("list");
  const [width, setWidth] = useState("desktop");
  const [chatOpen, setChatOpen] = useState(
    () => window.matchMedia("(min-width: 1051px)").matches,
  );
  const chatToggle = useRef<HTMLButtonElement>(null);
  const chatClose = useRef<HTMLButtonElement>(null);
  const focusChatOnOpen = useRef(false);
  function closeChat() {
    focusChatOnOpen.current = false;
    setChatOpen(false);
    chatToggle.current?.focus();
  }
  function toggleChat() {
    if (chatOpen) closeChat();
    else {
      focusChatOnOpen.current = true;
      setChatOpen(true);
    }
  }
  useEffect(() => {
    // Initial desktop visibility must not take focus from navigation or editing.
    if (chatOpen && focusChatOnOpen.current) {
      focusChatOnOpen.current = false;
      chatClose.current?.focus();
    }
  }, [chatOpen]);
  useEffect(() => {
    const compact = window.matchMedia("(max-width: 1050px)");
    const closeOnCompact = () => {
      if (compact.matches) {
        if (
          chatClose.current?.closest("aside")?.contains(document.activeElement)
        )
          chatToggle.current?.focus();
        focusChatOnOpen.current = false;
        setChatOpen(false);
      }
    };
    compact.addEventListener("change", closeOnCompact);
    return () => compact.removeEventListener("change", closeOnCompact);
  }, []);
  const promptKey = `tasteprint.${scope.id}.prompt`;
  const readPrompt = () => {
    try {
      return { value: localStorage.getItem(promptKey) || "", readError: false };
    } catch {
      return { value: "", readError: true };
    }
  };
  const [promptDraft, setPromptDraft] = useState(readPrompt);
  const prompt = promptDraft.value;
  const lastStoredPrompt = useRef(promptDraft.readError ? null : prompt);
  // Saved conversations remain in history. A late receipt must not revoke
  // another request's acknowledgement in this Workspace.
  const [committedPrompts, setCommittedPrompts] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const setPrompt = (value: string) =>
    setPromptDraft({ value, readError: false });
  const [promptSaveError, setPromptSaveError] = useState(false);
  useEffect(() => {
    // A failed read is not an empty saved prompt. Keep it until a successful
    // reread or explicit new input, rather than overwriting it on mount.
    if (promptDraft.readError) return;
    try {
      localStorage.setItem(promptKey, promptDraft.value);
      lastStoredPrompt.current = promptDraft.value;
      setPromptSaveError(false);
    } catch {
      setPromptSaveError(true);
    }
  }, [promptDraft, promptKey]);
  const promptNavigationNotice = useDraftWriteExitGuard(
    promptSaveError &&
      !promptDraft.readError &&
      prompt !== lastStoredPrompt.current &&
      !committedPrompts.has(prompt),
    "リクエストの下書きを保存できなかったため、移動を中止しました。対話パネルで保存を再試行してください。",
    {
      remainsMounted: (nextPath) =>
        steps.some((step) => nextPath === `${scope.route}/${step.id}`),
    },
  );
  const conversation = useQuery({
    queryKey: ["conversations", scope.id],
    queryFn: () => jsonRequest<Conversation[]>(`${scope.api}/conversations`),
  });
  const [notice, setNotice] = useState("");
  const [component, setComponent] = useState("Button");
  const [pattern, setPattern] = useState("ListPage");
  function selectPattern(name: string) {
    setPattern(name);
    setScreen(
      name === "SettingsSection"
        ? "settings"
        : name === "FormSection"
          ? "form"
          : "list",
    );
  }
  const connection = useQuery({
    queryKey: ["foundation-connection", scope.id, !!saved],
    enabled: !!saved,
    queryFn: async () => {
      const response = await fetch("/api/connection");
      if (!response.ok) throw new Error("接続できません");
      return response.json() as Promise<{ state: "ready" | "login-required" }>;
    },
  });
  const proposal = useMutation({
    mutationFn: async (text: string) => {
      if (
        !saved ||
        JSON.stringify(saved.design) !== JSON.stringify(state.design)
      )
        throw new Error("先に設計の変更を保存してください。");
      const message = await jsonRequest<Conversation>(
        `${scope.api}/conversations`,
        {
          baseRevision: saved.revision,
          text,
        },
      );
      await commitConversation(queryClient, message);
      setCommittedPrompts((previous) => new Set([...previous, text]));
      // The saved request is already available; history must not gate generation.
      void conversation.refetch();
      const data = await foundationRequest<{ candidates: Candidate[] }>(
        "/proposals",
        { baseRevision: saved.revision, prompt: text },
      );
      return {
        supported: true as const,
        ...data.candidates[0],
        candidates: data.candidates,
      };
    },
  });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  function resetEditorInput() {
    // A replacement must reset validation even without a mounted editor.
    setValidInput(true);
    setEditorVersion((v) => v + 1);
  }
  function resetDraftContext() {
    resetEditorInput();
    proposal.reset();
    setHistory([]);
  }
  function updateDesign(patch: Partial<Design>) {
    setHistory((h) => [...h.slice(-19), state.design]);
    setState((s) => ({ ...s, design: { ...s.design, ...patch } }));
    proposal.reset();
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setState((s) => ({ ...s, design: previous }));
    resetEditorInput();
    setHistory((h) => h.slice(0, -1));
    proposal.reset();
    setNotice("ひとつ前の設定に戻しました");
  }
  const displayDesign = proposal.data?.supported
    ? proposal.data.candidates[candidateIndex].design
    : state.design;
  const markdown = saved?.snapshot
    ? projectMarkdown({ ...saved, snapshot: saved.snapshot })
    : "";
  const ask = (text: string) => {
    if (!text.trim() || policyWriting.current || policyAttempt) return;
    setPrompt(text);
    setCandidateIndex(0);
    proposal.mutate(text);
  };

  const stale = !!saved && draftBase !== saved.revision;
  const editable = ["foundation", "components", "patterns", "preview"].includes(
    current.id,
  );
  const staged = displayDesign !== state.design;
  const policyLatest = useRef({ saved, validInput });
  policyLatest.current = { saved, validInput };
  const policyDisabledReason = !saved
    ? "確定版の読み込みを待ってください。"
    : policyAttempt
      ? "前の採用結果を確認するか、同じ採用を再試行してください。"
      : busy || proposal.isPending
        ? "処理が完了してから方針を保存してください。"
        : dirty || staged || !validInput || stale
          ? "未保存・未採用・古い設計があります。Foundationで保存・取消・最新の確定版を確認してください。"
          : undefined;
  function checkOverviewDraft() {
    let raw: string | null, draft: ReturnType<typeof parseOverviewDraft>;
    try {
      raw = localStorage.getItem(`tasteprint.${scope.id}.overview`);
      if (raw === null) return;
      draft = parseOverviewDraft(JSON.parse(raw));
    } catch {
      throw new Error(
        "概要の下書きを読めません。概要で保存・復旧を確認してから方針を保存してください。",
      );
    }
    if (
      draft.baseRevision !== saved!.revision ||
      JSON.stringify([draft.brief, draft.policies]) !==
        JSON.stringify([saved!.snapshot?.brief, saved!.snapshot?.policies])
    )
      throw new Error(
        "未保存・古い概要の下書きがあります。概要で保存・取消・最新の確定版を確認してください。",
      );
  }
  async function acceptPolicyReceipt(
    receipt: ReferenceAdoptionReceipt,
    attempt: ReferenceAdoptionAttempt,
  ) {
    const valid = z
      .object({
        revision: z.object({
          revision: z.literal(attempt.baseRevision + 1),
          createdAt: z.string().min(1),
          reason: z.string(),
          snapshot: z.object({
            projectId: z.literal(scope.id),
            brief: z.object({
              name: z.string(),
              purpose: z.string(),
              audience: z.string(),
              desired: z.string(),
              avoid: z.string(),
            }),
            policies: z
              .array(principleSchema.extend({ locked: z.boolean() }))
              .max(100)
              .refine((p) => new Set(p.map((v) => v.id)).size === p.length),
            sourceTasteProfileRevision: z.number().int().positive().nullable(),
            references: z.array(z.unknown()),
            maintained: z.array(
              z.object({ key: z.string(), reason: z.string() }),
            ),
            taste: z.object({
              // Read DTOs also contain legal legacy values; do not reapply input limits.
              answers: z.record(
                z.string(),
                z.enum(["a", "b", "both", "neither", "skip"]),
              ),
              reasons: z.record(z.string(), z.string()),
              principles: z.array(
                z.object({
                  id: z.string(),
                  target: z.string(),
                  text: z.string(),
                  reason: z.string(),
                  sources: z.array(z.string()),
                  locked: z.boolean(),
                }),
              ),
              dna: z.record(z.string(), z.number().nullable()),
              questionVersion: z.string(),
              comparisons: z.array(z.unknown()),
              references: z.array(z.unknown()),
              confirmed: z.boolean(),
            }),
          }),
        }),
        reference: z
          .object({
            name: z.string(),
            url: z.string(),
            likes: z.string(),
            dislikes: z.string(),
            selections: z.array(selectionSchema),
            id: z.literal(attempt.referenceId),
            version: z.number().int().min(attempt.version),
            accepted: z.array(z.number().int().nonnegative()),
            analysis: analysisSchema
              .extend({ findings: z.array(findingSchema) })
              .optional(),
            capture: z
              .object({
                capturedAt: z.string(),
                finalUrl: z.string(),
                viewport: z.object({
                  width: z.number().positive(),
                  height: z.number().positive(),
                }),
                structure: z.object({
                  title: z.string(),
                  headings: z.array(
                    z.object({ level: z.string(), text: z.string() }),
                  ),
                  landmarks: z.record(z.string(), z.number()),
                  controls: z.record(z.string(), z.number()),
                }),
              })
              .optional(),
            assetId: z.string().optional(),
            analysisJobId: z.string().optional(),
          })
          .refine((r) => !r.analysis || r.analysis.referenceId === r.id)
          .nullable(),
      })
      .safeParse(receipt);
    if (!valid.success)
      throw new Error(
        "採用の保存応答を確認できません。同じ採用結果を再取得してください。",
      );
    const result = parseRevision(receipt.revision);
    const policy = result.snapshot!.policies.find(
      (p) => p.id === `reference:${attempt.referenceId}:${attempt.index}`,
    );
    if (
      JSON.stringify(result.design) !== attempt.designSignature ||
      !policy ||
      JSON.stringify(principleSchema.parse(policy)) !== attempt.policySignature
    )
      throw new Error(
        "採用の保存内容が一致しません。同じ採用結果を再取得してください。",
      );
    await commitProjectRevision(queryClient, scope.id, result);
    await commitReferenceReply(
      queryClient,
      scope.id,
      attempt.referenceId,
      receipt.reference,
    );
    if (workspaceMounted.current) {
      const latest = Math.max(
        policyLatest.current.saved?.revision ?? 0,
        queryClient.getQueryData<{ current: Revision }>(["project", scope.id])
          ?.current.revision ?? 0,
      );
      foundationReadVersion.current++;
      setSaved((previous) =>
        previous && previous.revision > result.revision ? previous : result,
      );
      setRevisions((previous) =>
        previous.some((r) => r.revision === result.revision)
          ? previous
          : [...previous, result].sort((a, b) => a.revision - b.revision),
      );
      if (latest <= result.revision && policyLatest.current.validInput)
        setWorkspaceDraft((d) =>
          d.baseRevision === attempt.baseRevision &&
          JSON.stringify(d.state.design) === attempt.designSignature
            ? { ...d, baseRevision: result.revision }
            : d,
        );
      setPolicyAttempt(undefined);
      setPolicyReadError("");
      setPolicyNotice(
        `プロジェクト方針を設計 r${result.revision} に保存しました。数値設定は変えていません。概要では最新の確定版を読み込んで確認してください。${latest > result.revision ? ` 現在は r${latest} です。` : ""}`,
      );
    }
    void queryClient.invalidateQueries({
      queryKey: ["project", scope.id],
      exact: true,
    });
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
    return receipt.reference;
  }
  async function writePolicy(attempt: ReferenceAdoptionAttempt) {
    if (policyWriting.current) throw new Error("方針を保存中です。");
    policyWriting.current = true;
    setPolicySaving(true);
    setPolicyReadError("");
    try {
      const receipt = await jsonRequest<ReferenceAdoptionReceipt>(
        `${scope.api}/references/${attempt.referenceId}/accept-policy`,
        {
          baseRevision: attempt.baseRevision,
          version: attempt.version,
          index: attempt.index,
        },
      );
      return await acceptPolicyReceipt(receipt, attempt);
    } catch (e) {
      if (
        [400, 401, 403, 404, 409, 413].includes(
          (e as { status?: number }).status ?? 0,
        )
      ) {
        setPolicyAttempt(undefined);
        void queryClient.invalidateQueries({
          queryKey: ["project", scope.id],
          exact: true,
        });
      }
      throw e;
    } finally {
      policyWriting.current = false;
      if (workspaceMounted.current) setPolicySaving(false);
    }
  }
  async function adoptProjectReference(
    reference: SavedReference,
    index: number,
  ) {
    if (policyWriting.current) throw new Error("方針を保存中です。");
    if (policyDisabledReason) throw new Error(policyDisabledReason);
    checkOverviewDraft();
    const attempt = {
      referenceId: reference.id,
      version: reference.version,
      index,
      baseRevision: saved!.revision,
      designSignature: JSON.stringify(state.design),
      policySignature: JSON.stringify(
        principleSchema.parse({
          id: `reference:${reference.id}:${index}`,
          target: reference.analysis!.findings[index].aspect,
          text: reference.analysis!.findings[index].recommendation,
          reason: reference.analysis!.findings[index].interpretation,
          sources: [
            reference.url || reference.name,
            reference.analysis!.findings[index].evidence,
          ],
          locked: false,
        }),
      ),
    };
    setPolicyAttempt(attempt);
    return writePolicy(attempt);
  }
  async function recoverPolicy(retry = false) {
    if (!policyAttempt || policyWriting.current) return;
    if (retry) {
      try {
        await writePolicy(policyAttempt);
        void queryClient.invalidateQueries({
          queryKey: ["references", scope.id],
          exact: true,
        });
      } catch (e) {
        setPolicyReadError(
          e instanceof Error ? e.message : "採用結果を確認できません。",
        );
      }
      return;
    }
    setPolicySaving(true);
    setPolicyReadError("");
    try {
      const params = new URLSearchParams({
        baseRevision: String(policyAttempt.baseRevision),
        version: String(policyAttempt.version),
        index: String(policyAttempt.index),
      });
      const receipt = await jsonRequest<ReferenceAdoptionReceipt | null>(
        `${scope.api}/references/${policyAttempt.referenceId}/accept-policy/result?${params}`,
      );
      if (!receipt) {
        setPolicyReadError(
          "この採用の保存結果はまだ確認できません。同じ採用内容を保持しています。",
        );
        return;
      }
      await acceptPolicyReceipt(receipt, policyAttempt);
      void queryClient.invalidateQueries({
        queryKey: ["references", scope.id],
        exact: true,
      });
    } catch (e) {
      setPolicyReadError(
        e instanceof Error ? e.message : "採用結果を確認できません。",
      );
    } finally {
      if (workspaceMounted.current) setPolicySaving(false);
    }
  }
  const saveDisabledReason = !saved
    ? "確定版の読み込みを待ってください。"
    : stale
      ? "下書きの版が古くなっています。内容を確認し、最新の確定版を読み込んでください。"
      : !validInput
        ? "入力欄のエラーを修正すると保存できます。"
        : staged
          ? "AI候補を採用するか見送ってから手動の変更を保存してください。"
          : !dirty
            ? "保存する変更はありません。"
            : undefined;
  return (
    <div className={`workspace ${chatOpen ? "" : "chat-closed"}`}>
      <div className="workspace-body">
        <header className="topbar">
          <div className="topbar-location">
            <span className="topbar-prefix">Workspace</span>
            <ChevronRight size={13} />
            <span>{current.name}</span>
          </div>
          <div className="topbar-actions">
            <span className="save-status">
              設計 r{saved?.revision ?? "—"} · 出力は確定版を使用
            </span>
            <button
              className="icon-button"
              aria-label="元に戻す"
              title="元に戻す"
              onClick={undo}
              disabled={busy || !history.length}
            >
              <RotateCcw size={16} />
            </button>
            <Link
              className="button small"
              to="/$step"
              params={{ step: "export" }}
            >
              <ArrowDownToLine size={14} /> Export
            </Link>
            <button
              ref={chatToggle}
              className="icon-button chat-toggle"
              aria-label="対話パネルを切り替え"
              aria-expanded={chatOpen}
              aria-controls="workspace-conversation"
              onClick={toggleChat}
            >
              <Sparkles size={17} />
            </button>
          </div>
        </header>
        <div className="content-grid">
          <main className="main-content">
            <div className="page-heading">
              <div>
                <div className="eyebrow">
                  {String(steps.indexOf(current) + 1).padStart(2, "0")} / DESIGN
                  YOUR OWN LANGUAGE
                </div>
                <h1>
                  {current.name}
                  <span className="heading-period">.</span>
                </h1>
                <p>{current.label}</p>
              </div>
              <Pill>
                <span className="local-dot" /> プロジェクトの設計
              </Pill>
            </div>
            <DraftReadRecovery
              label="設計"
              recovery={{
                ...draftRecovery,
                retry: () => {
                  const loaded = draftRecovery.retry();
                  if (loaded) resetDraftContext();
                  return loaded;
                },
                replace: () =>
                  draftRecovery.retainedInput
                    ? draftRecovery.replace()
                    : draftRecovery.replace({
                        state: { ...state, design: saved!.design },
                        baseRevision: saved!.revision,
                      }),
              }}
              disabled={saving || historyLoading || reviewApplying || !saved}
            />
            {navigationNotice && <p role="status">{navigationNotice}</p>}
            {promptNavigationNotice && (
              <p role="alert">{promptNavigationNotice}</p>
            )}
            {editable && (
              <EditorActions
                scope={projectName}
                target={current.name}
                revision={saved?.revision ?? 0}
                dirty={dirty}
                busy={saving || reviewApplying}
                stale={stale}
                invalid={!validInput}
                error={foundationError || draftError}
                preview={dirty || staged}
                disabledReason={saveDisabledReason}
              >
                {staged && !stale ? (
                  <>
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() => {
                        proposal.reset();
                        setFoundationError("");
                      }}
                    >
                      見送る
                    </button>
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => {
                        if (proposal.data?.supported)
                          void commit("/apply", {
                            id: proposal.data.candidates[candidateIndex].id,
                          });
                      }}
                    >
                      採用する
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="button"
                      disabled={
                        !saved ||
                        busy ||
                        (!dirty && validInput && !stale && !staged)
                      }
                      onClick={() => {
                        setState((s) => ({ ...s, design: saved!.design }));
                        setDraftBase(saved!.revision);
                        resetDraftContext();
                        setFoundationError("");
                      }}
                    >
                      {stale
                        ? "最新の確定版を読み込む"
                        : "未保存の変更を取り消す"}
                    </button>
                    <button
                      className="button primary"
                      disabled={busy || !!saveDisabledReason}
                      onClick={() =>
                        void commit("/save", {
                          design: state.design,
                          reason: `手動で${current.name}を編集`,
                          requestId: crypto.randomUUID(),
                        })
                      }
                    >
                      変更を保存
                    </button>
                  </>
                )}
              </EditorActions>
            )}
            {historyError && editable && (
              <div className="editor-help" role="status">
                <p>{historyError}</p>
                <button
                  className="button small"
                  disabled={busy || historyLoading}
                  onClick={async () => {
                    setHistoryLoading(true);
                    await refreshHistory();
                    setHistoryLoading(false);
                  }}
                >
                  {historyLoading ? "履歴を取得中…" : "履歴を再取得"}
                </button>
              </div>
            )}
            {!editable && (
              <p role="status">
                {dirty || staged
                  ? "仮Previewを表示中。Exportは保存済みの確定版を出力します。"
                  : `確定した設計 r${saved?.revision ?? 0} を表示しています。`}
              </p>
            )}
            {current.id === "foundation" && (
              <>
                <div
                  className="foundation-tabs"
                  role="tablist"
                  aria-label="Foundation categories"
                >
                  {tabs.map((t, i) => (
                    <button
                      role="tab"
                      id={`foundation-tab-${t}`}
                      aria-controls="foundation-panel"
                      aria-selected={t === tab}
                      tabIndex={t === tab ? 0 : -1}
                      key={t}
                      onClick={() => setTab(t)}
                      onKeyDown={(e) => {
                        if (
                          !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                            e.key,
                          )
                        )
                          return;
                        e.preventDefault();
                        const next =
                          e.key === "Home"
                            ? 0
                            : e.key === "End"
                              ? tabs.length - 1
                              : (i +
                                  (e.key === "ArrowRight" ? 1 : -1) +
                                  tabs.length) %
                                tabs.length;
                        setTab(tabs[next]);
                        (
                          e.currentTarget.parentElement?.children[
                            next
                          ] as HTMLElement
                        ).focus();
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <section
                  className="foundation-editor"
                  id="foundation-panel"
                  role="tabpanel"
                  aria-labelledby={`foundation-tab-${tab}`}
                  tabIndex={0}
                >
                  <div className="section-label">
                    <span>
                      {tab === "Colors"
                        ? "A quiet palette, with a point of view."
                        : "Small decisions. A consistent language."}
                    </span>
                    <span className="mono">
                      {tab === "Colors"
                        ? "01 — PALETTE"
                        : `${String(tabs.indexOf(tab) + 1).padStart(2, "0")} — ${tab.toUpperCase()}`}
                    </span>
                  </div>
                  <fieldset
                    className="foundation-inputs"
                    disabled={!saved || busy}
                  >
                    <FoundationEditor
                      key={editorVersion}
                      design={state.design}
                      tab={tab}
                      onTabChange={setTab}
                      onChange={updateDesign}
                      onValidityChange={setValidInput}
                    />
                  </fieldset>
                  <details>
                    <summary>
                      確定履歴（revision {saved?.revision ?? "未接続"}）
                    </summary>
                    {revisions
                      .slice()
                      .reverse()
                      .map((r) => (
                        <div key={r.revision}>
                          r{r.revision} · {r.reason} ·{" "}
                          {new Date(r.createdAt).toLocaleString()}{" "}
                          <button
                            className="button small"
                            disabled={busy || r.revision === saved?.revision}
                            onClick={() =>
                              void commit("/restore", {
                                baseRevision: saved!.revision,
                                target: r.revision,
                                requestId: crypto.randomUUID(),
                              })
                            }
                          >
                            r{r.revision}を復元
                          </button>
                        </div>
                      ))}
                  </details>
                </section>
                <div className="section-heading">
                  <div>
                    <h2>
                      In context <span>実画面で確かめる</span>
                    </h2>
                  </div>
                  <span className="live-label">
                    <span className="local-dot" /> Live preview
                  </span>
                </div>
                <PreviewArea
                  design={displayDesign}
                  screen={screen}
                  setScreen={setScreen}
                  width={width}
                  setWidth={setWidth}
                />
                <div className="preview-note">
                  <CircleHelp size={14} />
                  <span>
                    色だけでなく、文字・余白・構成との相性も見てみましょう。
                  </span>
                  <Link to="/$step" params={{ step: "preview" }}>
                    Open preview <ArrowRight size={13} />
                  </Link>
                </div>
              </>
            )}
            {current.id === "inspiration" && (
              <>
                <p>保存先: {projectName}（このプロジェクト固有）</p>
                <p>
                  「プロジェクト方針として保存」で参考の採用と方針を新しい設計revisionに同時保存し、提案・Review・Exportに使用します。数値設定や共通の好みは変えません。参考を更新・削除しても保存済み方針は保持し、概要で確認・編集します。
                </p>
                {policyDisabledReason && (
                  <p role="status">
                    {policyDisabledReason}{" "}
                    <Link to="/$step" params={{ step: "foundation" }}>
                      Foundation
                    </Link>{" "}
                    /{" "}
                    <Link to="/$step" params={{ step: "overview" }}>
                      概要
                    </Link>
                  </p>
                )}
                {policyNotice && <p role="status">{policyNotice}</p>}
                {policyReadError && <p role="alert">{policyReadError}</p>}
                {policyAttempt && (
                  <div>
                    <p role="status">
                      採用結果を確認するまで、新しい方針は保存しません。
                    </p>
                    <button
                      className="button"
                      disabled={policySaving}
                      onClick={() => void recoverPolicy()}
                    >
                      採用結果を再取得
                    </button>
                    <button
                      className="button"
                      disabled={policySaving}
                      onClick={() => void recoverPolicy(true)}
                    >
                      同じ採用を再試行
                    </button>
                  </div>
                )}
                <References
                  newUrlDraft={{
                    value: newReferenceUrl,
                    onChange: setNewReferenceUrl,
                  }}
                  projectAdoption={{
                    disabledReason: policyDisabledReason,
                    hasPolicy: (id, index) =>
                      !!saved?.snapshot?.policies.some(
                        (p) => p.id === `reference:${id}:${index}`,
                      ),
                    save: adoptProjectReference,
                  }}
                  onChange={(references) =>
                    setState((s) => ({
                      ...s,
                      references: references.map((r) => ({
                        id: r.id,
                        name: r.name,
                        url: r.url,
                        aspects: r.selections.map((s) => s.aspect),
                        principles: r.accepted.map(
                          (i) => r.analysis!.findings[i],
                        ),
                      })),
                    }))
                  }
                />
                <div className="bottom-next">
                  <span>「好き」の輪郭を、少しずつ。</span>
                  <Link
                    className="button primary"
                    to="/$step"
                    params={{ step: "taste" }}
                  >
                    好みを見比べる <ArrowRight size={15} />
                  </Link>
                </div>
              </>
            )}
            {current.id === "taste" && (
              <section>
                <h2>採用した好み</h2>
                <p>
                  このプロジェクトの確定版を使用しています。共通の回答変更は「自分の好み」で保存し、概要から差分を取り込んでください。
                </p>
                <pre className="taste-snapshot">
                  {JSON.stringify(saved?.snapshot?.taste, null, 2)}
                </pre>
                <Link to="/$step" params={{ step: "taste" }}>
                  自分の好みを見直す
                </Link>
              </section>
            )}
            {current.id === "preview" && (
              <>
                <div className="intro-strip">
                  <Monitor size={20} />
                  <p>
                    一覧・設定・フォームを切り替えて、ひとつの設計を確かめる。
                    <small>
                      検索、フィルタ、フォーム入力を実際に試せます。
                    </small>
                  </p>
                </div>
                <PreviewArea
                  design={displayDesign}
                  screen={screen}
                  setScreen={setScreen}
                  width={width}
                  setWidth={setWidth}
                />
                <div className="preview-settings">
                  <Range
                    label="角丸"
                    disabled={busy || proposal.isPending}
                    value={state.design.radius}
                    min={0}
                    max={20}
                    onChange={(radius) => updateDesign({ radius })}
                  />
                  <Range
                    label="余白"
                    disabled={busy || proposal.isPending}
                    value={state.design.spacing}
                    min={8}
                    max={24}
                    onChange={(spacing) => updateDesign({ spacing })}
                  />
                </div>
              </>
            )}
            {current.id === "components" && (
              <>
                <div className="foundation-tabs">
                  {[
                    "Button",
                    "Input",
                    "Select",
                    "Checkbox",
                    "Tabs",
                    "Dialog",
                    "Table",
                    "Badge",
                  ].map((c) => (
                    <button
                      key={c}
                      aria-pressed={component === c}
                      onClick={() => setComponent(c)}
                      className={component === c ? "active-tab" : ""}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <fieldset
                  disabled={!saved || busy}
                  className="foundation-inputs"
                >
                  <LibraryEditor
                    key={editorVersion}
                    onValidityChange={setValidInput}
                    design={state.design}
                    kind="components"
                    name={component}
                    onSelect={(name) => setComponent(name as typeof component)}
                    onChange={updateDesign}
                  />
                </fieldset>
                <PreviewFrame
                  design={displayDesign}
                  screen={`component:${component}`}
                />
              </>
            )}
            {current.id === "patterns" && (
              <>
                <div className="pattern-grid">
                  {[
                    "PageHeader",
                    "FilterBar",
                    "ListPage",
                    "SettingsSection",
                    "FormSection",
                    "EmptyState",
                  ].map((p, i) => (
                    <button
                      className={`pattern-card ${pattern === p ? "selected" : ""}`}
                      key={p}
                      onClick={() => selectPattern(p)}
                    >
                      <div className={`pattern-drawing pattern-${i}`}>
                        <i />
                        <i />
                        <i />
                        <i />
                      </div>
                      <span>{p}</span>
                      {pattern === p && <Check size={14} />}
                    </button>
                  ))}
                </div>
                <div className="section-heading">
                  <h2>
                    {pattern} <span>使用例</span>
                  </h2>
                  <Pill>Template</Pill>
                </div>
                <fieldset
                  disabled={!saved || busy}
                  className="foundation-inputs"
                >
                  <LibraryEditor
                    key={editorVersion}
                    onValidityChange={setValidInput}
                    design={state.design}
                    kind="patterns"
                    name={pattern}
                    onSelect={selectPattern}
                    onChange={updateDesign}
                  />
                </fieldset>
                <PreviewFrame
                  design={displayDesign}
                  screen={`pattern:${pattern}`}
                />
              </>
            )}
            {(current.id === "components" || current.id === "patterns") && (
              <section className="foundation-editor">
                <details>
                  <summary>
                    確定履歴（revision {saved?.revision ?? "未接続"}）
                  </summary>
                  {revisions
                    .slice()
                    .reverse()
                    .map((r) => (
                      <div key={r.revision}>
                        r{r.revision} · {r.reason} ·{" "}
                        {new Date(r.createdAt).toLocaleString()}{" "}
                        <button
                          className="button small"
                          disabled={busy || r.revision === saved?.revision}
                          onClick={() =>
                            void commit("/restore", {
                              baseRevision: saved!.revision,
                              target: r.revision,
                              requestId: crypto.randomUUID(),
                            })
                          }
                        >
                          r{r.revision}を復元
                        </button>
                      </div>
                    ))}
                </details>
              </section>
            )}
            <ReviewPanel
              active={current.id === "review"}
              saved={saved}
              hasUnsavedDesign={dirty || draftRecovery.blocked}
              onApplyingChange={(applying) => {
                foundationReadVersion.current++;
                setReviewApplying(applying);
              }}
              applied={async (r) => {
                foundationReadVersion.current++;
                if (workspaceMounted.current) {
                  // A newer Foundation read may have completed while this
                  // Review apply reply was delayed.
                  setSaved((previous) =>
                    previous && previous.revision > r.revision ? previous : r,
                  );
                  setDraftBase(r.revision);
                  setState((s) => ({ ...s, design: r.design }));
                  resetDraftContext();
                  setRevisions((v) => [...v, r]);
                }
                // A committed receipt still belongs to this project after navigation.
                await commitProjectRevision(queryClient, scope.id, r);
                void queryClient.invalidateQueries({
                  queryKey: ["project", scope.id],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["projects"],
                });
              }}
            />
            {current.id === "export" && (
              <>
                <div className="export-banner">
                  <div>
                    <Code2 size={24} />
                    <h2>Your taste, written down.</h2>
                    <p>
                      Foundationの確定revision {saved?.revision ?? "未接続"}{" "}
                      と回答を出力します。未保存の編集と未採用候補は含みません。
                    </p>
                  </div>
                  <Pill>Draft export</Pill>
                </div>
              </>
            )}
            {saved && (
              <ExportHistory
                revision={saved.revision}
                active={current.id === "export"}
                archived={archived}
              />
            )}
            {current.id === "export" && (
              <>
                <div className="code-preview">
                  <div>
                    <span className="local-dot" /> DESIGN.md{" "}
                    <span>MARKDOWN</span>
                  </div>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label="DESIGN.md プレビュー"
                  >
                    {markdown}
                  </pre>
                </div>
                <p className="muted export-note">
                  一括 ZIP には DTCG トークン、React テンプレート、3画面の
                  PNG、導入手順と manifest が含まれます。
                </p>
              </>
            )}
            <footer className="page-footer">
              <span>TASTEPRINT / PERSONAL DESIGN WORKSPACE</span>
              <span>Made of your decisions.</span>
            </footer>
          </main>
          {chatOpen && (
            <aside className="conversation" id="workspace-conversation">
              <div className="conversation-header">
                <div>
                  <Sparkles size={17} />
                  <strong>Design companion</strong>
                </div>
                <button
                  ref={chatClose}
                  className="icon-button"
                  aria-label="対話パネルを閉じる"
                  onClick={closeChat}
                >
                  <PanelRightClose size={16} />
                </button>
              </div>
              <div className="connection-status">
                <span
                  className={connection.isError ? "offline-dot" : "local-dot"}
                />
                {connection.isError
                  ? "APIに接続できません"
                  : connection.data?.state === "ready"
                    ? "Codex接続準備完了"
                    : "Codex認証を確認してください"}
                <span>ChatGPT認証を使用</span>
              </div>
              <div className="conversation-content">
                {promptDraft.readError && (
                  <div role="alert" className="error-text">
                    <p>
                      保存済みのリクエストを読み込めません。保存した内容は保持しています。再読込するか、新しい内容を入力してください。
                    </p>
                    <button
                      className="button"
                      onClick={() => {
                        const recovered = readPrompt();
                        if (!recovered.readError)
                          lastStoredPrompt.current = recovered.value;
                        setPromptDraft(recovered);
                      }}
                    >
                      リクエスト下書きを再読込
                    </button>
                  </div>
                )}
                {promptSaveError && (
                  <div role="alert" className="error-text">
                    <p>
                      リクエストの下書きを保存できません。入力はこの画面に保持しています。
                    </p>
                    <button
                      className="button"
                      onClick={() => setPromptDraft((draft) => ({ ...draft }))}
                    >
                      リクエスト下書きを保存
                    </button>
                  </div>
                )}
                {(conversation.error || conversation.isFetching) && (
                  <div>
                    {conversation.error ? (
                      <p role="alert" className="error-text">
                        対話履歴を取得できませんでした。表示中の履歴と入力は保持しています。
                        {conversation.error.message}
                      </p>
                    ) : (
                      <p role="status">対話履歴を取得中…</p>
                    )}
                    <button
                      className="button"
                      disabled={
                        busy || proposal.isPending || conversation.isFetching
                      }
                      onClick={() => void conversation.refetch()}
                    >
                      対話履歴を再取得
                    </button>
                  </div>
                )}
                {conversation.data?.map((m) => (
                  <p key={m.id}>{m.text}</p>
                ))}
                <div className="companion-avatar">
                  <Fingerprint size={23} />
                </div>
                <h3>A little more you.</h3>
                <p>
                  曖昧な「好き」を、ひとつずつ。
                  <br />
                  実画面を見ながら、あなたの言葉で
                  <br />
                  調整していきましょう。
                </p>
                <div className="context-label">CURRENT CONTEXT</div>
                <div className="context-box">
                  <Palette size={16} />
                  <div>
                    {current.name}
                    <small>{projectName}</small>
                  </div>
                </div>
                <div className="companion-message">
                  <div>
                    <Sparkles size={13} /> Try a small change
                  </div>
                  <p>
                    たとえば、こんなふうに。
                    <br />
                    提案はまずプレビューで確認して、
                    <br />
                    気に入ったら採用できます。
                  </p>
                </div>
                <div className="suggested-prompts">
                  {[
                    "角丸をもう少し弱くしたい",
                    "一覧の余白を詰めたい",
                    "アクセントを青に変更",
                  ].map((text) => (
                    <button
                      key={text}
                      disabled={busy || proposal.isPending || !!policyAttempt}
                      onClick={() => ask(text)}
                    >
                      {text}
                      <ArrowUp size={12} />
                    </button>
                  ))}
                </div>
                {proposal.isPending && (
                  <p className="muted" role="status">
                    <LoaderCircle size={14} className="spin" />{" "}
                    Codex候補を作成中…
                  </p>
                )}
                {proposal.isError && (
                  <p className="error-text" role="alert">
                    {proposal.error.message}
                  </p>
                )}
                {proposal.data && (
                  <div className="proposal" role="status">
                    <span className="context-label">CODEX PROPOSAL</span>
                    {proposal.data.supported ? (
                      <>
                        <div className="proposal-actions">
                          {proposal.data.candidates.map((c, i) => (
                            <button
                              className="button small"
                              aria-pressed={candidateIndex === i}
                              disabled={busy}
                              key={c.id}
                              onClick={() => setCandidateIndex(i)}
                            >
                              候補 {i + 1}
                            </button>
                          ))}
                        </div>
                        <p>
                          {proposal.data.candidates[candidateIndex].explanation}
                        </p>
                        <div className="proposal-diff">
                          {configurationDiff(
                            state.design,
                            proposal.data.candidates[candidateIndex].design,
                          ).map((change) => (
                            <div key={change.path}>
                              <span>
                                {change.path}
                                <small>
                                  影響: {affectedScreens(change.path)}
                                </small>
                              </span>
                              <del>{JSON.stringify(change.before)}</del>
                              <ArrowRight size={11} />
                              <strong>{JSON.stringify(change.after)}</strong>
                            </div>
                          ))}
                        </div>
                        <small>プレビューに仮反映しています</small>
                        <p>画面上部の保存バーから採用・見送りを選べます。</p>
                      </>
                    ) : (
                      <p>候補はありません。</p>
                    )}
                  </div>
                )}
              </div>
              <div className="conversation-input">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask(prompt);
                  }}
                >
                  <label className="sr-only" htmlFor="prompt">
                    デザインへのリクエスト
                  </label>
                  <textarea
                    id="prompt"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="もう少し、こんな感じに…"
                    maxLength={1000}
                  />
                  <div>
                    <span>試して、選んで、あなたの形に。</span>
                    <button
                      aria-label="提案を依頼"
                      disabled={
                        busy ||
                        !prompt.trim() ||
                        proposal.isPending ||
                        !!policyAttempt
                      }
                    >
                      <ArrowUp size={17} />
                    </button>
                  </div>
                </form>
                <p>
                  このプロジェクトの確定設計・用途・採用した好みと根拠・リクエストをCodexへ送信します
                </p>
              </div>
            </aside>
          )}
        </div>
      </div>
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
          <button aria-label="通知を閉じる" onClick={() => setNotice("")}>
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
function Range({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <label className="range-control">
      <span>
        {label}
        <strong>
          {value}
          <small>px</small>
        </strong>
      </span>
      <input
        type="range"
        aria-label={label}
        disabled={disabled}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div>
        <small>{min}px</small>
        <small>{max}px</small>
      </div>
    </label>
  );
}
function PreviewArea({
  design,
  screen,
  setScreen,
  width,
  setWidth,
}: {
  design: Design;
  screen: string;
  setScreen: (s: string) => void;
  width: string;
  setWidth: (s: string) => void;
}) {
  return (
    <div className="preview-container">
      <div className="preview-toolbar">
        <div>
          {[
            ["list", "List"],
            ["settings", "Settings"],
            ["form", "Form"],
          ].map(([id, name]) => (
            <button
              key={id}
              className={screen === id ? "selected" : ""}
              onClick={() => setScreen(id)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="viewport-buttons">
          {[
            { id: "desktop", Icon: Monitor, text: "Desktop 1440px" },
            { id: "tablet", Icon: Tablet, text: "Tablet 768px" },
            { id: "mobile", Icon: Smartphone, text: "Mobile 390px" },
          ].map(({ id, Icon, text }) => (
            <button
              aria-label={text}
              aria-pressed={width === id}
              className={width === id ? "selected" : ""}
              key={id}
              onClick={() => setWidth(id)}
            >
              <Icon size={14} />
            </button>
          ))}
        </div>
      </div>
      <div
        className={`preview-stage viewport-${width}`}
        tabIndex={0}
        role="region"
        aria-label="画面プレビュー（左右キーでスクロール）"
      >
        <PreviewFrame
          design={design}
          screen={screen}
          width={width === "mobile" ? 390 : width === "tablet" ? 768 : 1440}
        />
      </div>
    </div>
  );
}
