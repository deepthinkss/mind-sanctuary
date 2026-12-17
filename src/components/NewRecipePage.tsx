import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, BookOpen, Check, FileText, FolderOpen, Loader2, Plus, Sparkles, Tags, Trash2 } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AiProgress } from "@/components/AiProgress";
import type { AiPreview } from "@/components/NoteInput";
import { supabase } from "@/integrations/supabase/client";
import { loadFolderSettings, processNoteBody } from "@/lib/folderSettings";
import { normalizeWithUserFolders } from "@/lib/folderSettings";
import { toast } from "sonner";

export function NewRecipePage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<AiPreview | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveIdRef = useRef<string | null>(null);
  const saveInFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const applySession = (nextSession: Session | null) => {
      if (cancelled) return;
      setSession(nextSession);
      setAuthLoading(false);
    };

    void supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      applySession(currentSession);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const handlePreview = async () => {
    if (!content.trim() || analyzing || saving) return;
    setAnalyzing(true);
    setPreviewError(null);
    setSaveError(null);
    setPreview(null);
    try {
      const settings = await loadFolderSettings();
      const { data, error } = await supabase.functions.invoke("process-note", {
        body: processNoteBody(content.trim(), settings),
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setPreview({
        summary: typeof data?.summary === "string" ? data.summary : null,
        tags: Array.isArray(data?.tags) ? data.tags.filter((tag: unknown): tag is string => typeof tag === "string") : [],
        folder: typeof data?.folder === "string" ? data.folder : "Uncategorized",
      });
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "Could not prepare the filing preview.");
    } finally {
      setAnalyzing(false);
    }
  };

  const addTag = () => {
    const tag = tagInput.trim();
    if (!tag || !preview || preview.tags.some((current) => current.toLowerCase() === tag.toLowerCase())) return;
    setPreview({ ...preview, tags: [...preview.tags, tag] });
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    if (!preview) return;
    setPreview({ ...preview, tags: preview.tags.filter((current) => current !== tag) });
  };

  const handleSave = async () => {
    if (!session || !preview || !content.trim() || saving || saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setSaving(true);
    setSaveError(null);
    if (!saveIdRef.current) saveIdRef.current = crypto.randomUUID();

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user || user.id !== session.user.id) throw new Error("Your sign-in expired. Sign in again before saving this recipe.");

      const settings = await loadFolderSettings();
      const folder = normalizeWithUserFolders(preview.folder, settings.folders);
      const noteTitle = title.trim() || content.split(/\r?\n/)[0]?.trim().slice(0, 120) || "Untitled recipe";
      const noteData = {
        title: noteTitle,
        content: content.trim(),
        summary: preview.summary?.trim() || null,
        tags: preview.tags.map((tag) => tag.trim()).filter(Boolean),
        folder,
      };
      const noteId = saveIdRef.current;
      const { error: insertError } = await supabase
        .from("notes")
        .insert({ id: noteId, user_id: user.id, ...noteData });

      if (insertError) {
        if (insertError.code !== "23505") throw insertError;
        const { data: existing, error: lookupError } = await supabase
          .from("notes")
          .select("id, title, content, summary, tags, folder")
          .eq("id", noteId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (lookupError || !existing) throw insertError;

        const alreadySaved = existing.title === noteData.title
          && existing.content === noteData.content
          && existing.summary === noteData.summary
          && JSON.stringify(existing.tags ?? []) === JSON.stringify(noteData.tags)
          && existing.folder === noteData.folder;
        if (!alreadySaved) {
          const { error: updateError } = await supabase
            .from("notes")
            .update(noteData)
            .eq("id", noteId)
            .eq("user_id", user.id);
          if (updateError) throw updateError;
        }
      }

      saveIdRef.current = null;
      toast.success(folder.toLowerCase() === "recipes" ? "Recipe saved to Recipes" : `Recipe saved to ${folder}`);
      if (folder.toLowerCase() === "recipes") {
        await navigate({ to: "/recipes" });
      } else {
        await navigate({ to: "/" });
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save this recipe. Please try again.");
    } finally {
      setSaving(false);
      saveInFlightRef.current = false;
    }
  };

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center" aria-label="Loading account">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </main>
    );
  }

  if (!session) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <BookOpen className="h-10 w-10 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold text-foreground">Sign in to add a recipe</h1>
          <p className="mt-2 text-sm text-muted-foreground">Your recipe notes are private to your account.</p>
        </div>
        <Button asChild variant="outline"><Link to="/">Go to sign in</Link></Button>
      </main>
    );
  }

  const normalizedPreviewFolder = preview?.folder.trim().toLowerCase();

  return (
    <main className="min-h-screen bg-background px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex items-center justify-between gap-4 border-b pb-5">
          <div className="flex min-w-0 items-center gap-3">
            <Button asChild variant="ghost" size="icon" title="Back to recipes">
              <Link to="/recipes" aria-label="Back to recipes"><ArrowLeft className="h-4 w-4" /></Link>
            </Button>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-muted-foreground">Recipes</p>
              <h1 className="truncate text-2xl font-bold text-foreground">Add a recipe</h1>
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link to="/recipes">Recipe index</Link>
          </Button>
        </header>

        <div className="mb-8 grid gap-2 sm:grid-cols-3" aria-label="Recipe filing steps">
          <div className="flex items-center gap-3 border-b py-3 sm:border-b-0 sm:border-r sm:pr-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">1</span>
            <span className="text-sm font-medium text-foreground">Write the recipe</span>
          </div>
          <div className="flex items-center gap-3 border-b py-3 sm:border-b-0 sm:border-r sm:px-4">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${preview ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>
              {preview ? <Check className="h-4 w-4" /> : "2"}
            </span>
            <span className="text-sm font-medium text-foreground">Review filing</span>
          </div>
          <div className="flex items-center gap-3 py-3 sm:pl-4">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${saving ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>3</span>
            <span className="text-sm font-medium text-foreground">Save recipe</span>
          </div>
        </div>

        <section aria-labelledby="recipe-details-title" className="grid gap-8 border-y py-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)] lg:gap-10">
          <div className="min-w-0">
            <div className="mb-5 flex items-center gap-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <h2 id="recipe-details-title" className="text-lg font-semibold text-foreground">Recipe details</h2>
            </div>
            <label htmlFor="recipe-title" className="mb-1.5 block text-sm font-medium text-foreground">Title</label>
            <Input
              id="recipe-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Sunday tomato sauce"
              maxLength={120}
              disabled={saving}
              className="mb-5 h-11"
            />
            <label htmlFor="recipe-content" className="mb-1.5 block text-sm font-medium text-foreground">Ingredients and method</label>
            <textarea
              id="recipe-content"
              value={content}
              onChange={(event) => {
                setContent(event.target.value);
                setPreview(null);
                setSaveError(null);
              }}
              placeholder="Add ingredients, amounts, cooking steps, and any notes for next time…"
              rows={15}
              maxLength={12000}
              disabled={saving}
              className="w-full resize-y rounded-md border bg-background p-3 text-sm leading-6 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{content.length.toLocaleString()} / 12,000</span>
              <Button onClick={() => void handlePreview()} disabled={!content.trim() || analyzing || saving} className="gap-2">
                {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {analyzing ? "Preparing preview…" : preview ? "Refresh filing preview" : "Preview filing"}
              </Button>
            </div>
            {previewError && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium">Filing preview wasn’t ready</p>
                  <p className="mt-1 break-words text-xs">{previewError}</p>
                </div>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="mb-5 flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-lg font-semibold text-foreground">Filing preview</h2>
            </div>
            {analyzing ? (
              <div className="border-y py-5">
                <AiProgress active />
              </div>
            ) : preview ? (
              <div>
                <p className="mb-4 text-sm text-muted-foreground">Review each result before saving.</p>
                <div className="space-y-3">
                  <article className="rounded-md border bg-card p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-secondary-foreground"><FileText className="h-3.5 w-3.5" /></span>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">01 · Summary</p>
                        <h3 className="text-sm font-semibold text-foreground">What the recipe is about</h3>
                      </div>
                    </div>
                    <textarea
                      aria-label="Recipe summary"
                      value={preview.summary ?? ""}
                      onChange={(event) => setPreview({ ...preview, summary: event.target.value })}
                      rows={3}
                      disabled={saving}
                      className="w-full resize-y rounded-md border bg-background p-2.5 text-sm leading-5 text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </article>

                  <article className="rounded-md border bg-card p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-secondary-foreground"><Tags className="h-3.5 w-3.5" /></span>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">02 · Tags</p>
                        <h3 className="text-sm font-semibold text-foreground">Search labels</h3>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {preview.tags.map((tag) => (
                        <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-tag-bg px-2.5 py-1 text-xs text-tag-foreground">
                          {tag}
                          <Button variant="ghost" size="icon" className="h-4 w-4" onClick={() => removeTag(tag)} disabled={saving} aria-label={`Remove ${tag} tag`}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </span>
                      ))}
                      {preview.tags.length === 0 && <span className="text-xs text-muted-foreground">No tags yet</span>}
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Input
                        value={tagInput}
                        onChange={(event) => setTagInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === ",") {
                            event.preventDefault();
                            addTag();
                          }
                        }}
                        placeholder="Add a tag"
                        aria-label="Add a tag"
                        disabled={saving}
                        className="h-9"
                      />
                      <Button variant="outline" size="icon" onClick={addTag} disabled={!tagInput.trim() || saving} aria-label="Add tag">
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </article>

                  <article className="rounded-md border bg-card p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-secondary-foreground"><FolderOpen className="h-3.5 w-3.5" /></span>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">03 · Folder</p>
                        <h3 className="text-sm font-semibold text-foreground">Where it will be saved</h3>
                      </div>
                    </div>
                    <Input
                      value={preview.folder}
                      onChange={(event) => setPreview({ ...preview, folder: event.target.value })}
                      aria-label="Filing folder"
                      maxLength={32}
                      disabled={saving}
                      className="h-9"
                    />
                    {normalizedPreviewFolder && normalizedPreviewFolder !== "recipes" && (
                      <p className="mt-2 text-xs text-muted-foreground">This folder is outside Recipes. Change it to Recipes for it to appear in this list.</p>
                    )}
                  </article>
                </div>

                {saveError && (
                  <div role="alert" className="mt-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium">Recipe wasn’t saved. Your draft is still here.</p>
                      <p className="mt-1 break-words text-xs">{saveError}</p>
                    </div>
                  </div>
                )}

                <div className="mt-5 flex justify-end">
                  <Button onClick={() => void handleSave()} disabled={saving || !preview.folder.trim()} className="gap-2">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {saving ? "Saving recipe…" : saveError ? "Retry save" : "Save recipe"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-48 flex-col items-center justify-center border-y px-5 py-8 text-center">
                <Sparkles className="mb-3 h-6 w-6 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">Filing results will appear here</p>
                <p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">Preview the summary, tags, and folder, then make any changes before saving.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}