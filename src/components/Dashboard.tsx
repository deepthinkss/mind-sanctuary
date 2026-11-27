import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { NoteInput } from "@/components/NoteInput";
import { NoteCard } from "@/components/NoteCard";
import { SearchBar } from "@/components/SearchBar";
import { FolderSidebar } from "@/components/FolderSidebar";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { StatusFilter, type NoteStatus } from "@/components/StatusFilter";
import { DateFilter } from "@/components/DateFilter";
import { TagFilter } from "@/components/TagFilter";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CommandPalette } from "@/components/CommandPalette";
import { TimelineView } from "@/components/TimelineView";
import { FocusMode } from "@/components/FocusMode";
import { SecondBrainChat } from "@/components/SecondBrainChat";
import { KnowledgeDashboard } from "@/components/KnowledgeDashboard";
import { TopicClusters } from "@/components/TopicClusters";
import { TodoList } from "@/components/TodoList";
import { GraphView } from "@/components/GraphView";
import { GoalsView } from "@/components/GoalsView";
import { Brain, LogOut, FileText, Clock, LayoutGrid, Focus, BarChart3, Network, ListTodo, Share2, Target, RotateCw, Loader2, History, Settings2, ArrowRight, Sparkles, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Tables } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { ClientOnly, getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { HealthStatus } from "@/components/HealthStatus";
import { AiActivityBanner, type AiErrorMap, type AiSuccess } from "@/components/AiActivityBanner";
import { normalizeFolderName } from "@/lib/folders";
import {
  FolderSettings,
  DEFAULT_FOLDER_SETTINGS,
  loadFolderSettings,
  normalizeWithUserFolders,
  processNoteBody,
} from "@/lib/folderSettings";

type NoteWithMeta = Tables<"notes"> & { _questions?: string[] };
const HomeRoute = getRouteApi("/");

const HOW_IT_WORKS_SAMPLE = "I simmered San Marzano tomatoes with garlic and basil for three hours, and saved the ingredients and timing for next time.";

export function Dashboard() {
  const { editNote } = HomeRoute.useSearch();
  const navigate = useNavigate();
  const [notes, setNotes] = useState<NoteWithMeta[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"todos" | "grid" | "timeline" | "dashboard" | "clusters" | "graph" | "goals">("grid");
  const [goalNoteIds, setGoalNoteIds] = useState<Set<string>>(new Set());
  const [focusMode, setFocusMode] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const [aiErrors, setAiErrors] = useState<AiErrorMap>({});
  const [lastAiSuccess, setLastAiSuccess] = useState<AiSuccess | null>(null);
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<NoteStatus>("all");
  const [isRetryingAll, setIsRetryingAll] = useState(false);
  const [retryErrors, setRetryErrors] = useState<Record<string, string>>({});

  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [folderSettings, setFolderSettings] = useState<FolderSettings>(DEFAULT_FOLDER_SETTINGS);
  const [folderSettingsReady, setFolderSettingsReady] = useState(false);
  const [isRunningSample, setIsRunningSample] = useState(false);
  const [sampleResult, setSampleResult] = useState<{ summary: string; tags: string[]; folder: string } | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);

  const handleRenameFolder = useCallback(async (oldName: string, newName: string) => {
    const { error } = await supabase.from("notes").update({ folder: newName }).eq("folder", oldName);
    if (error) { toast.error("Failed to rename folder"); return; }
    setNotes((prev) => prev.map((n) => (n.folder === oldName ? { ...n, folder: newName } : n)));
    setExtraFolders((prev) => prev.map((f) => (f === oldName ? newName : f)));
    toast.success(`Renamed to "${newName}"`);
  }, []);

  const handleDeleteFolder = useCallback(async (name: string) => {
    const { error } = await supabase.from("notes").update({ folder: "Uncategorized" }).eq("folder", name);
    if (error) { toast.error("Failed to delete folder"); return; }
    setNotes((prev) => prev.map((n) => (n.folder === name ? { ...n, folder: "Uncategorized" } : n)));
    setExtraFolders((prev) => prev.filter((f) => f !== name));
    toast.success(`Folder "${name}" removed`);
  }, []);

  const handleCreateFolder = useCallback((name: string) => {
    setExtraFolders((prev) => (prev.includes(name) ? prev : [...prev, name]));
  }, []);

  const markProcessing = useCallback((id: string, on: boolean) => {
    setProcessingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }, []);

  const recordAiError = useCallback((fn: string, err: any) => {
    const message = err?.message || (typeof err === "string" ? err : "Unknown error");
    setAiErrors((prev) => ({ ...prev, [fn]: { message, at: new Date().toISOString() } }));
  }, []);

  const recordAiSuccess = useCallback((fn: string, summary: string) => {
    setAiErrors((prev) => {
      if (!(fn in prev)) return prev;
      const next = { ...prev };
      delete next[fn];
      return next;
    });
    setLastAiSuccess({ fn, summary, at: new Date().toISOString() });
  }, []);

  const callAiFn = useCallback(
    async <T,>(fn: string, body: any, summarize: (data: T) => string): Promise<T> => {
      const maxAttempts = 3;
      let lastErr: any = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const { data, error } = await supabase.functions.invoke(fn, { body });
        // Treat in-payload error as failure too (edge fn may return {error} with 200)
        const payloadErr = !error && data && typeof data === "object" && (data as any).error
          ? new Error(String((data as any).error))
          : null;
        const effErr = error || payloadErr;

        if (!effErr) {
          try { recordAiSuccess(fn, summarize(data as T)); } catch { /* ignore */ }
          return data as T;
        }

        lastErr = effErr;
        const msg = String(effErr.message || effErr).toLowerCase();
        const status = (effErr as any)?.context?.status ?? (effErr as any)?.status;
        const isKeyErr = msg.includes("api_key") || msg.includes("api key") || msg.includes("not configured") || msg.includes("unauthorized") || status === 401;
        const isTransient = status === 429 || (typeof status === "number" && status >= 500) || msg.includes("ai processing failed") || msg.includes("failed to fetch") || msg.includes("network");
        const retryable = isKeyErr || isTransient;

        if (!retryable || attempt === maxAttempts) {
          recordAiError(fn, effErr);
          throw effErr;
        }
        // Exponential backoff with jitter: 600ms, 1500ms
        const delay = 400 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
        console.warn(`[${fn}] attempt ${attempt} failed (${msg}); retrying in ${delay}ms`);
        await new Promise((r) => setTimeout(r, delay));
      }
      throw lastErr;
    },
    [recordAiError, recordAiSuccess]
  );

  useEffect(() => {
    fetchNotes();
    fetchGoalNoteIds();
    loadFolderSettings().then((s) => {
      setFolderSettings(s);
      setExtraFolders((prev) => {
        const merged = [...prev];
        s.folders.forEach((f) => {
          if (!merged.some((x) => x.toLowerCase() === f.toLowerCase())) merged.push(f);
        });
        return merged;
      });
    }).finally(() => setFolderSettingsReady(true));
  }, []);

  useEffect(() => {
    if (!editNote || !notes.some((note) => note.id === editNote)) return;
    void navigate({ to: "/", search: { editNote: undefined }, replace: true });
  }, [editNote, notes, navigate]);

  const runHowItWorksSample = async () => {
    if (!folderSettingsReady || isRunningSample) return;
    setIsRunningSample(true);
    setSampleError(null);
    setSampleResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("process-note", {
        body: processNoteBody(HOW_IT_WORKS_SAMPLE, folderSettings),
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setSampleResult({
        summary: data?.summary || "No summary returned.",
        tags: Array.isArray(data?.tags) ? data.tags : [],
        folder: data?.folder || "Uncategorized",
      });
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : "The sample could not be filed. Please try again.");
    } finally {
      setIsRunningSample(false);
    }
  };

  const fetchGoalNoteIds = async () => {
    const { data } = await supabase.from("goal_notes").select("note_id");
    if (data) setGoalNoteIds(new Set(data.map((d: any) => d.note_id)));
  };

  const fetchNotes = async () => {
    const { data, error } = await supabase
      .from("notes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      toast.error("Failed to load notes");
      console.error(error);
    } else {
      setNotes(data || []);
    }
    setLoading(false);
  };

  const handleUpdateFolder = useCallback(async (id: string, folder: string) => {
    const next = normalizeFolderName(folder);
    const { data: updated, error } = await supabase
      .from("notes")
      .update({ folder: next })
      .eq("id", id).select().single();
    if (error) { toast.error("Failed to move note"); return; }
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...updated } : n)));
    setExtraFolders((prev) => (prev.includes(next) ? prev : [...prev, next]));
    toast.success(`Moved to "${next}"`);
  }, []);

  const applyAiFolder = useCallback((folder: string) => {
    const f = normalizeWithUserFolders(folder, folderSettings.folders);
    setExtraFolders((prev) => (prev.includes(f) ? prev : [...prev, f]));
    setSelectedFolder((current) => {
      if (current === null) return null;
      if (current === f) return current;
      toast.info(`Switched to "${f}" folder`);
      return f;
    });
  }, [folderSettings]);


  const handleSave = async (content: string, title: string, ai?: { summary: string | null; tags: string[]; folder: string }, saveId?: string) => {
    setIsProcessing(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Insert immediately so the card shows up; AI fills in summary/tags after.
      const initial = ai
        ? { summary: ai.summary, tags: ai.tags, folder: normalizeWithUserFolders(ai.folder, folderSettings.folders) }
        : { summary: null as string | null, tags: [] as string[], folder: "Uncategorized" };
      const noteTitle = title.trim() || content.split(/\r?\n/)[0]?.trim().slice(0, 120) || "Untitled note";
      const noteId = saveId || crypto.randomUUID();
      const { data: insertedNote, error: insertError } = await supabase
        .from("notes")
        .insert({ id: noteId, user_id: user.id, title: noteTitle, content, ...initial })
        .select()
        .single();
      let note = insertedNote;
      if (insertError) {
        if (insertError.code !== "23505") throw insertError;
        const { data: existingNote, error: lookupError } = await supabase
          .from("notes")
          .select("*")
          .eq("id", noteId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (lookupError || !existingNote) throw insertError;

        const sameSave = existingNote.title === noteTitle
          && existingNote.content === content
          && existingNote.summary === initial.summary
          && JSON.stringify(existingNote.tags || []) === JSON.stringify(initial.tags)
          && existingNote.folder === initial.folder;
        if (sameSave) {
          note = existingNote;
        } else {
          const { data: updatedNote, error: updateError } = await supabase
            .from("notes")
            .update({ title: noteTitle, content, ...initial })
            .eq("id", noteId)
            .eq("user_id", user.id)
            .select()
            .single();
          if (updateError) throw updateError;
          note = updatedNote;
        }
      }
      if (!note) throw new Error("The note could not be confirmed as saved. Please retry.");
      setNotes((prev) => [note, ...prev.filter((existing) => existing.id !== note.id)]);


      if (ai) {

        recordAiSuccess("process-note", ai.summary || "Processed note");
        toast.success("Note saved & organized by AI");
        applyAiFolder(initial.folder);
      } else {
        toast.success("Note saved — organizing with AI…");
        markProcessing(note.id, true);
        (async () => {
          try {
            const data = await callAiFn<any>("process-note", processNoteBody(content, folderSettings), (d) => d?.summary || "Processed note");
            const aiData = { summary: data?.summary || null, tags: data?.tags || [], folder: normalizeWithUserFolders(data?.folder, folderSettings.folders) };
            const { data: updated } = await supabase
              .from("notes")
              .update(aiData)
              .eq("id", note.id).select().single();
            if (updated) {
              setNotes((prev) => prev.map((n) => (n.id === note.id ? updated : n)));
              applyAiFolder(updated.folder || "Uncategorized");
            }
          } catch (e) {
            console.error("AI organize failed:", e);
          } finally {
            markProcessing(note.id, false);
          }
        })();
      }

      // Auto-link new note with existing notes (background)
      (async () => {
        try {
          const others = notes.filter((n) => n.id !== note.id);
          if (others.length === 0) return;
          const linkData = await callAiFn<any>(
            "link-notes",
            { content, notes: others },
            (d) => `Found ${d?.relations?.length || 0} related note(s)`
          );
          const rels = linkData?.relations || [];
          if (rels.length > 0) {
            const rows = rels.map((r: any) => ({
              user_id: user.id,
              source_note_id: note.id,
              target_note_id: r.target_note_id,
              relation_type: r.relation_type,
              confidence: r.confidence,
            }));
            await supabase.from("note_relations").upsert(rows, { onConflict: "source_note_id,target_note_id,relation_type" });
          }
        } catch (e) { console.error("auto-link failed:", e); }
      })();
    } catch (err: any) {
      console.error("Save error:", err);
      toast.error(err.message || "Failed to save note");
      // Rethrow so surfaces like Focus Mode can show an inline retry banner.
      throw err;
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("notes").delete().eq("id", id);
    if (error) toast.error("Failed to delete note");
    else setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleEdit = async (id: string, content: string, title?: string) => {
    markProcessing(id, true);
    try {
      const aiData = await callAiFn<any>("process-note", processNoteBody(content, folderSettings), (d) => d?.summary || "Processed note");
      const existingTitle = notes.find((note) => note.id === id)?.title;
      const nextTitle = title?.trim() || existingTitle || content.split(/\r?\n/)[0]?.trim().slice(0, 120) || "Untitled note";
      const { data: updated, error: updateError } = await supabase
        .from("notes")
        .update({ title: nextTitle, content, summary: aiData?.summary || null, tags: aiData?.tags || [], folder: normalizeWithUserFolders(aiData?.folder, folderSettings.folders) })
        .eq("id", id).select().single();
      if (updateError) throw updateError;
      setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
      applyAiFolder(updated.folder || "Uncategorized");
      toast.success("Note updated & re-processed by AI");
    } catch (err: any) {
      console.error("Edit error:", err);
      toast.error(err.message || "Failed to update note");
      throw err;
    } finally {
      markProcessing(id, false);
    }
  };

  const handleRewrite = useCallback(async (id: string, content: string, action: string) => {
    markProcessing(id, true);
    try {
      const data = await callAiFn<any>(
        "rewrite-note",
        { content, action },
        (d) => `${action}: ${(d?.result || "").slice(0, 80)}`
      );
      if (!data?.result) throw new Error("No result returned");
      const aiData = await callAiFn<any>("process-note", processNoteBody(data.result, folderSettings), (d) => d?.summary || "Processed note");
      const { data: updated, error: updateError } = await supabase
        .from("notes")
        .update({ content: data.result, summary: aiData?.summary || null, tags: aiData?.tags || [], folder: normalizeWithUserFolders(aiData?.folder, folderSettings.folders) })
        .eq("id", id).select().single();
      if (updateError) throw updateError;
      setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
      applyAiFolder(updated.folder || "Uncategorized");
      toast.success(`Note ${action === "expand" ? "expanded" : action === "simplify" ? "simplified" : "rewritten"} by AI`);
    } catch (err: any) {
      console.error("Rewrite error:", err);
      toast.error(err.message || "Failed to rewrite note");
    } finally {
      markProcessing(id, false);
    }
  }, [callAiFn, markProcessing, applyAiFolder, folderSettings]);

  const handleRetryProcess = useCallback(async (id: string): Promise<boolean> => {
    const note = notes.find((n) => n.id === id);
    if (!note) return false;
    setRetryErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    markProcessing(id, true);
    try {
      // Smart retry: regenerate summary + tags only. Never touch note.content.
      // Preserve the user's existing folder if they already have one; otherwise
      // adopt the AI's suggestion so uncategorized notes still get filed.
      const aiData = await callAiFn<any>("process-note", processNoteBody(note.content, folderSettings), (d) => d?.summary || "Regenerated summary & tags");
      const keepFolder = note.folder && note.folder !== "Uncategorized";
      const update: { summary: string | null; tags: string[]; folder?: string } = {
        summary: aiData?.summary || null,
        tags: aiData?.tags || [],
      };
      if (!keepFolder && aiData?.folder) update.folder = normalizeWithUserFolders(aiData.folder, folderSettings.folders);

      const { data: updated, error: updateError } = await supabase
        .from("notes")
        .update(update)
        .eq("id", id).select().single();
      if (updateError) throw updateError;
      setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
      if (!keepFolder) applyAiFolder(updated.folder || "Uncategorized");
      toast.success("Summary & tags regenerated", {
        description: updated.summary ? updated.summary.slice(0, 80) + (updated.summary.length > 80 ? "…" : "") : `Tags: ${updated.tags?.join(", ") || "none"}`,
      });
      return true;
    } catch (err: any) {
      console.error("Retry error:", err);
      const message = err?.message || "Failed to regenerate summary & tags";
      setRetryErrors((prev) => ({ ...prev, [id]: message }));
      toast.error("Retry failed", { description: message });
      return false;
    } finally {
      markProcessing(id, false);
    }
  }, [notes, callAiFn, markProcessing, applyAiFolder, folderSettings]);

  const handleRetryAllFailed = useCallback(async () => {
    const failed = notes.filter((n) => !n.summary && !processingIds.has(n.id));
    if (failed.length === 0) {
      toast.info("No failed notes to retry");
      return;
    }
    setIsRetryingAll(true);
    toast.info(`Retrying ${failed.length} failed note${failed.length === 1 ? "" : "s"}…`);
    let ok = 0;
    let fail = 0;
    const concurrency = 3;
    let cursor = 0;
    const worker = async () => {
      while (cursor < failed.length) {
        const idx = cursor++;
        const n = failed[idx];
        const success = await handleRetryProcess(n.id).catch(() => false);
        if (success) ok++;
        else fail++;
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, failed.length) }, worker));
      if (fail === 0) toast.success(`Re-processed ${ok} note${ok === 1 ? "" : "s"}`);
      else toast.warning(`Re-processed ${ok}, ${fail} still failing`);
    } finally {
      setIsRetryingAll(false);
    }
  }, [notes, processingIds, handleRetryProcess]);


  const handleGenerateQuestions = useCallback(async (id: string) => {
    try {
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      const data = await callAiFn<any>(
        "generate-questions",
        { content: note.content },
        (d) => `${(d?.questions || []).length} question(s) generated`
      );
      if (!data?.questions) throw new Error("No questions returned");
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, _questions: data.questions } : n)));
      toast.success("Reflective questions generated");
    } catch (err: any) {
      console.error("Questions error:", err);
      toast.error(err.message || "Failed to generate questions");
    }
  }, [notes, callAiFn]);

  const handleTogglePin = useCallback(async (id: string, pinned: boolean) => {
    const { error } = await supabase.from("notes").update({ pinned }).eq("id", id);
    if (error) {
      toast.error("Failed to update pin");
    } else {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, pinned } : n)));
      toast.success(pinned ? "Note pinned" : "Note unpinned");
    }
  }, []);

  const handleUpdateTags = useCallback(async (id: string, tags: string[]) => {
    const { error } = await supabase.from("notes").update({ tags }).eq("id", id);
    if (error) {
      toast.error("Failed to update tags");
    } else {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, tags } : n)));
    }
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const toggleTheme = () => { document.documentElement.classList.toggle("dark"); };

  const folders = useMemo(() => {
    const set = new Set(notes.map((n) => n.folder || "Uncategorized"));
    return Array.from(set).sort();
  }, [notes]);

  const tagStats = useMemo(() => {
    const counts: Record<string, number> = {};
    notes.forEach((n) => (n.tags || []).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count }));
  }, [notes]);

  const statusOf = useCallback(
    (n: NoteWithMeta): Exclude<NoteStatus, "all"> => {
      if (processingIds.has(n.id)) return "processing";
      if (n.summary) return "ready";
      return "failed";
    },
    [processingIds]
  );

  const statusCounts = useMemo(() => {
    const c = { processing: 0, ready: 0, failed: 0 };
    notes.forEach((n) => { c[statusOf(n)]++; });
    return c;
  }, [notes, statusOf]);

  const filteredNotes = useMemo(() => {
    let result: NoteWithMeta[] = notes;

    if (selectedFolder) result = result.filter((n) => (n.folder || "Uncategorized") === selectedFolder);
    if (statusFilter !== "all") result = result.filter((n) => statusOf(n) === statusFilter);
    if (selectedTags.length > 0) {
      result = result.filter((n) => selectedTags.every((t) => (n.tags || []).includes(t)));
    }
    if (selectedDate) {
      const dateStr = selectedDate.toISOString().slice(0, 10);
      result = result.filter((n) => n.created_at.slice(0, 10) === dateStr);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (n) => n.content.toLowerCase().includes(q) || n.summary?.toLowerCase().includes(q) || n.tags?.some((t) => t.toLowerCase().includes(q)) || n.folder?.toLowerCase().includes(q)
      );
    }
    return result.sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [notes, search, selectedFolder, selectedDate, selectedTags, statusFilter, statusOf]);

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <FolderSidebar
          notes={notes}
          selected={selectedFolder}
          onSelect={setSelectedFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
          onCreateFolder={handleCreateFolder}
          extraFolders={extraFolders}
        />
        <div className="mx-auto min-h-screen w-full max-w-5xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
          <div className="mb-2 flex items-center">
            <SidebarTrigger />
          </div>
      <ClientOnly fallback={null}>
        <CommandPalette onNewNote={() => noteInputRef.current?.focus()} onFocusSearch={() => searchRef.current?.focus()} onToggleTheme={toggleTheme} onSignOut={handleSignOut} isDark={isDark} />
      </ClientOnly>
      <ClientOnly fallback={null}>
        <FocusMode
          isOpen={focusMode}
          onClose={() => setFocusMode(false)}
          onSave={handleSave}
          isProcessing={isProcessing}
          aiError={aiErrors["process-note"]?.message ?? null}
          onDismissAiError={() => setAiErrors((prev) => { const n = { ...prev }; delete n["process-note"]; return n; })}
          onRetryAi={async () => {
            const target = notes.find((n) => !n.summary && !processingIds.has(n.id));
            if (!target) {
              toast.info("No failed note to retry");
              return false;
            }
            return handleRetryProcess(target.id);
          }}
        />
      </ClientOnly>

      {/* Header */}
      <header className="relative mb-4 flex items-center justify-center sm:mb-6">
        <div className="flex flex-col items-center gap-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary shadow-lg sm:h-14 sm:w-14">
            <Brain className="h-6 w-6 text-primary-foreground sm:h-7 sm:w-7" />
          </div>
          <div className="text-center">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-4xl">Knowledge Hub</h1>
            <p className="hidden text-xs text-muted-foreground sm:block">Press <kbd className="rounded border bg-muted px-1 py-0.5 text-[10px] font-mono">⌘K</kbd> for commands</p>
          </div>
        </div>
        <div className="absolute right-0 top-0 flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => setFocusMode(true)} title="Focus Mode">
            <Focus className="h-4 w-4" />
          </Button>
          <Button asChild variant="ghost" size="icon" title="Version history">
            <Link to="/history" aria-label="Version history">
              <History className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="icon" title="Recipes">
            <Link to="/recipes" aria-label="Recipes">
              <BookOpen className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="icon" title="Folder settings">
            <Link to="/folder-settings" aria-label="Folder settings">
              <Settings2 className="h-4 w-4" />
            </Link>
          </Button>
          <ClientOnly fallback={null}>
            <HealthStatus />
          </ClientOnly>
          <ClientOnly fallback={null}>
            <ThemeToggle />
          </ClientOnly>
          <Button variant="ghost" size="icon" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* AI activity (errors + last success) */}
      <AiActivityBanner
        errors={aiErrors}
        lastSuccess={lastAiSuccess}
        onDismissError={(fn) => setAiErrors((prev) => { const n = { ...prev }; delete n[fn]; return n; })}
        onDismissSuccess={() => setLastAiSuccess(null)}
      />

      {/* Note Input */}
      <div className="mb-4 sm:mb-6">
        <NoteInput onSave={handleSave} isProcessing={isProcessing} textareaRef={noteInputRef} />
      </div>

      {/* How it works */}
      <section aria-labelledby="how-it-works-title" className="mb-5 border-y py-4 sm:mb-6 sm:py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase text-muted-foreground">A real example</p>
            <h2 id="how-it-works-title" className="text-lg font-semibold text-foreground">How it works</h2>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={runHowItWorksSample}
            disabled={!folderSettingsReady || isRunningSample}
            className="gap-1.5"
          >
            {isRunningSample ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {isRunningSample ? "Filing sample…" : "Run sample filing"}
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-start">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-medium text-muted-foreground">01 · Sample note</p>
            <p className="text-sm leading-relaxed text-foreground">“{HOW_IT_WORKS_SAMPLE}”</p>
          </div>
          <ArrowRight className="hidden h-4 w-4 text-muted-foreground md:mt-5 md:block" aria-hidden="true" />
          <div className="min-w-0">
            <p className="mb-1 text-xs font-medium text-muted-foreground">02 · Your saved filing rules</p>
            <p className="text-sm leading-relaxed text-foreground">
              {folderSettingsReady
                ? folderSettings.guidance.trim() || "No extra guidance saved. The organizer uses your folder list and its standard filing rules."
                : "Loading your saved folder guidance…"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {folderSettings.folders.some((folder) => folder.toLowerCase() === "recipes")
                ? "Recipes is in your folder list."
                : "Recipes is not currently in your saved folder list."}
            </p>
          </div>
          <ArrowRight className="hidden h-4 w-4 text-muted-foreground md:mt-5 md:block" aria-hidden="true" />
          <div className="min-w-0" aria-live="polite">
            <p className="mb-1 text-xs font-medium text-muted-foreground">03 · AI filing result</p>
            {sampleError ? (
              <p role="alert" className="text-sm text-destructive">{sampleError}</p>
            ) : sampleResult ? (
              <div>
                <p className="text-sm font-medium text-foreground">{sampleResult.folder}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{sampleResult.summary}</p>
                {sampleResult.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sampleResult.tags.map((tag) => (
                      <span key={tag} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{tag}</span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">Run the sample to see its summary, tags, and folder. Nothing will be saved.</p>
            )}
          </div>
        </div>
      </section>

      {/* Search & Filter */}
      {notes.length > 0 && (
        <div className="mb-3 space-y-2 sm:mb-4 sm:space-y-3">
          <SearchBar value={search} onChange={setSearch} inputRef={searchRef} />
          <div className="flex flex-wrap items-center gap-2">
            <DateFilter selectedDate={selectedDate} onSelect={setSelectedDate} />
            {folders.length > 1 && selectedFolder && (
              <button
                onClick={() => setSelectedFolder(null)}
                className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                title="Clear folder filter"
              >
                {selectedFolder} ✕
              </button>
            )}
            <StatusFilter selected={statusFilter} counts={statusCounts} onSelect={setStatusFilter} />
            {statusCounts.failed > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={handleRetryAllFailed}
                disabled={isRetryingAll}
                title={`Retry ${statusCounts.failed} failed note${statusCounts.failed === 1 ? "" : "s"}`}
              >
                {isRetryingAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />}
                Retry all failed ({statusCounts.failed})
              </Button>
            )}

            {/* View toggle */}
            <div className="ml-auto flex items-center rounded-md border bg-muted p-0.5">
              <Button variant={viewMode === "todos" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("todos")}>
                <ListTodo className="h-3 w-3" /> Todos
              </Button>
              <Button variant={viewMode === "grid" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("grid")}>
                <LayoutGrid className="h-3 w-3" /> Grid
              </Button>
              <Button variant={viewMode === "timeline" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("timeline")}>
                <Clock className="h-3 w-3" /> Timeline
              </Button>
              <Button variant={viewMode === "dashboard" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("dashboard")}>
                <BarChart3 className="h-3 w-3" /> Insights
              </Button>
              <Button variant={viewMode === "clusters" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("clusters")}>
                <Network className="h-3 w-3" /> Clusters
              </Button>
              <Button variant={viewMode === "graph" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("graph")}>
                <Share2 className="h-3 w-3" /> Graph
              </Button>
              <Button variant={viewMode === "goals" ? "default" : "ghost"} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setViewMode("goals")}>
                <Target className="h-3 w-3" /> Goals
              </Button>
            </div>
          </div>
          {tagStats.length > 0 && (
            <TagFilter
              tags={tagStats}
              selected={selectedTags}
              onToggle={(t) => setSelectedTags((prev) => prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t])}
              onClear={() => setSelectedTags([])}
            />
          )}
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="py-16 text-center text-sm text-muted-foreground sm:py-20">Loading...</div>
      ) : viewMode === "todos" ? (
        <ClientOnly fallback={null}>
          <div
            key="todos-view"
            className="mx-auto w-full max-w-5xl animate-slide-in-right rounded-xl border bg-card/40 p-4 shadow-sm sm:p-8"
          >
            <TodoList />
          </div>
        </ClientOnly>
      ) : viewMode === "dashboard" ? (
        <KnowledgeDashboard notes={notes} />
      ) : viewMode === "clusters" ? (
        <TopicClusters notes={notes} />
      ) : viewMode === "graph" ? (
        <GraphView notes={notes} goalNoteIds={goalNoteIds} />
      ) : viewMode === "goals" ? (
        <div
          key="goals-view"
          className="mx-auto w-full max-w-5xl animate-slide-in-right rounded-xl border bg-card/40 p-4 shadow-sm sm:p-8"
        >
          <GoalsView notes={notes} />
        </div>
      ) : filteredNotes.length === 0 ? (
        <div className="py-16 text-center sm:py-20">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            {notes.length === 0 ? "No notes yet. Start with a brain dump above!" : "No notes match your search."}
          </p>
        </div>
      ) : viewMode === "timeline" ? (
        <TimelineView notes={filteredNotes} retryErrors={retryErrors} processingIds={processingIds} onDelete={handleDelete} onEdit={handleEdit} onTogglePin={handleTogglePin} onUpdateTags={handleUpdateTags} onUpdateFolder={handleUpdateFolder} folderOptions={folders} onRewrite={handleRewrite} onGenerateQuestions={handleGenerateQuestions} onRetryProcess={handleRetryProcess} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredNotes.map((note) => (
            <NoteCard key={note.id} note={note} startInEditMode={editNote === note.id} retryError={retryErrors[note.id]} isAiProcessing={processingIds.has(note.id)} onDelete={handleDelete} onEdit={handleEdit} onTogglePin={handleTogglePin} onUpdateTags={handleUpdateTags} onUpdateFolder={handleUpdateFolder} folderOptions={folders} onRewrite={handleRewrite} onGenerateQuestions={handleGenerateQuestions} onRetryProcess={handleRetryProcess} />
          ))}
        </div>
      )}

          {/* Second Brain Chat */}
          <ClientOnly fallback={null}>
            <SecondBrainChat notes={notes} />
          </ClientOnly>
        </div>
      </div>
    </SidebarProvider>
  );
}
