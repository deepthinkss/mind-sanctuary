import { useState, useEffect, useRef } from "react";
import { Folder, Trash2, Pencil, Check, X, Loader2, Pin, PinOff, Plus, RefreshCw, HelpCircle, ChevronDown, Download, History, Sparkles, AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Tables } from "@/integrations/supabase/types";
import ReactMarkdown from "react-markdown";
import { CodeBlock } from "@/components/CodeBlock";
import { NoteHistoryDialog } from "@/components/NoteHistoryDialog";
import { AiProgress } from "@/components/AiProgress";
import { normalizeFolderName } from "@/lib/folders";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NoteCardProps {
  note: Tables<"notes">;
  startInEditMode?: boolean;
  isAiProcessing?: boolean;
  retryError?: string;
  folderOptions?: string[];
  onDelete: (id: string) => void;
  onEdit: (id: string, content: string, title?: string) => Promise<void>;
  onTogglePin: (id: string, pinned: boolean) => void;
  onUpdateTags: (id: string, tags: string[]) => void;
  onUpdateFolder?: (id: string, folder: string) => Promise<void> | void;
  onRewrite: (id: string, content: string, action: string) => Promise<void>;
  onGenerateQuestions: (id: string) => Promise<void>;
  onRetryProcess?: (id: string) => Promise<boolean | void>;
}

export function NoteCard({ note, startInEditMode = false, isAiProcessing = false, retryError, folderOptions = [], onDelete, onEdit, onTogglePin, onUpdateTags, onUpdateFolder, onRewrite, onGenerateQuestions, onRetryProcess }: NoteCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isEditing, setIsEditing] = useState(startInEditMode);
  const [editTitle, setEditTitle] = useState(note.title);
  const [editContent, setEditContent] = useState(note.content);
  const [isSaving, setIsSaving] = useState(false);
  const [isEditingTags, setIsEditingTags] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [isRewriting, setIsRewriting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [isHighlighted, setIsHighlighted] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [isEditingFolder, setIsEditingFolder] = useState(false);
  const [folderInput, setFolderInput] = useState(note.folder || "Uncategorized");
  const [isSavingFolder, setIsSavingFolder] = useState(false);

  useEffect(() => {
    if (startInEditMode) {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [startInEditMode]);

  const commitFolder = async () => {
    if (!onUpdateFolder || isSavingFolder) return;
    const next = normalizeFolderName(folderInput);
    setIsEditingFolder(false);
    if (next === (note.folder || "Uncategorized")) return;
    setIsSavingFolder(true);
    try {
      await onUpdateFolder(note.id, next);
    } finally {
      setIsSavingFolder(false);
    }
  };


  const date = new Date(note.created_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  useEffect(() => {
    if (!isRetrying && note.summary && !isAiProcessing) {
      setIsHighlighted(true);
      const timer = setTimeout(() => setIsHighlighted(false), 1500);
      return () => clearTimeout(timer);
    }
  }, [isRetrying, note.summary, isAiProcessing]);

  const handleSave = async () => {
    if (!editContent.trim() || isSaving) return;
    setIsSaving(true);
    try {
      await onEdit(note.id, editContent.trim(), editTitle.trim());
      setIsEditing(false);
      setIsHighlighted(true);
      setTimeout(() => setIsHighlighted(false), 1500);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setEditTitle(note.title);
    setEditContent(note.content);
    setIsEditing(false);
  };

  const handleRewrite = async (action: string) => {
    setIsRewriting(true);
    try {
      await onRewrite(note.id, note.content, action);
    } finally {
      setIsRewriting(false);
    }
  };

  const handleGenerateQuestions = async () => {
    setIsGenerating(true);
    try {
      await onGenerateQuestions(note.id);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExport = () => {
    const safeTitle = (note.summary || note.content.slice(0, 40))
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 60) || "note";
    const blob = new Blob([note.content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeTitle}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAddTag = () => {
    const tag = tagInput.trim().toLowerCase();
    if (!tag || (note.tags || []).includes(tag)) {
      setTagInput("");
      return;
    }
    onUpdateTags(note.id, [...(note.tags || []), tag]);
    setTagInput("");
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateTags(note.id, (note.tags || []).filter((t) => t !== tagToRemove));
  };

  const handleTagKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddTag();
    } else if (e.key === "Escape") {
      setIsEditingTags(false);
      setTagInput("");
    }
  };

  const isLocked = isRetrying || isAiProcessing;

  return (
    <div ref={cardRef} className={`group relative flex flex-col rounded-lg border bg-card p-3 shadow-sm transition-colors hover:bg-surface-hover sm:p-4 ${note.pinned ? "border-primary/40 ring-1 ring-primary/20" : ""} ${isLocked ? "pointer-events-none opacity-70" : ""} ${isHighlighted ? "animate-card-highlight" : ""}`}>
      <div className="mb-2 flex items-start justify-between">
        {isEditingFolder ? (
          <div className="flex items-center gap-1">
            <Folder className="h-3 w-3 text-muted-foreground" />
            <input
              list={`folders-${note.id}`}
              value={folderInput}
              autoFocus
              onChange={(e) => setFolderInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitFolder(); }
                if (e.key === "Escape") { setIsEditingFolder(false); setFolderInput(note.folder || "Uncategorized"); }
              }}
              onBlur={commitFolder}
              placeholder="Folder name"
              className="h-6 w-36 rounded border bg-background px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <datalist id={`folders-${note.id}`}>
              {folderOptions.map((f) => <option key={f} value={f} />)}
            </datalist>
            {isSavingFolder && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Folder className="h-3 w-3" />
            {onUpdateFolder ? (
              <button
                onClick={() => { setFolderInput(note.folder || "Uncategorized"); setIsEditingFolder(true); }}
                className="rounded px-1 -mx-1 hover:bg-muted hover:text-foreground"
                title="Change folder"
                disabled={isLocked}
              >
                {note.folder || "Uncategorized"}
              </button>
            ) : (
              <span>{note.folder || "Uncategorized"}</span>
            )}
            {note.pinned && <Pin className="h-3 w-3 text-primary" />}
          </div>
        )}

        <div className="flex items-center gap-1">
          <span className="text-xs text-muted-foreground">{date}</span>
          {!isEditing && (
            <>
              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={() => onTogglePin(note.id, !note.pinned)} title={note.pinned ? "Unpin" : "Pin"} disabled={isLocked}>
                {note.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
              </Button>

              {/* Rewrite dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" disabled={isLocked || isRewriting} title="Rewrite">
                    {isRewriting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem onClick={() => handleRewrite("rewrite")}>✨ Improve clarity</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleRewrite("expand")}>📝 Expand ideas</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleRewrite("simplify")}>🎯 Simplify</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleRewrite("professional")}>💼 Professional tone</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleRewrite("casual")}>😊 Casual tone</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Generate questions */}
              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={handleGenerateQuestions} disabled={isLocked || isGenerating} title="Generate questions">
                {isGenerating ? <Loader2 className="h-3 w-3 animate-spin" /> : <HelpCircle className="h-3 w-3" />}
              </Button>

              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={handleExport} title="Export as markdown" disabled={isLocked}>
                <Download className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={() => setShowHistory(true)} title="Version history" disabled={isLocked}>
                <History className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={() => setIsEditing(true)} disabled={isLocked}>
                <Pencil className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100" onClick={() => onDelete(note.id)} disabled={isLocked}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </>
          )}
        </div>
      </div>

      {isEditing ? (
        <div className="flex flex-col gap-2">
          <Input
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            placeholder="Note title"
            maxLength={120}
            aria-label="Note title"
            className="font-semibold"
            disabled={isSaving}
          />
          <textarea
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            className="min-h-[80px] w-full resize-none rounded-md border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-ring"
            disabled={isSaving}
          />
          <div className="flex items-center gap-1.5 self-end">
            <Button variant="ghost" size="sm" onClick={handleCancel} disabled={isSaving} className="h-7 gap-1 px-2 text-xs">
              <X className="h-3 w-3" /> Cancel
            </Button>
            <Button size="sm" onClick={handleSave} disabled={!editContent.trim() || isSaving} className="h-7 gap-1 px-2 text-xs">
              {isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              Re-process & Save
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-2 flex items-start justify-between gap-2">
            <h2 className="min-w-0 break-words text-base font-semibold text-foreground">{note.title || "Untitled note"}</h2>
            <Button variant="ghost" size="icon" aria-label="Edit note title" title="Edit note title" className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" onClick={() => { setEditTitle(note.title || ""); setEditContent(note.content); setIsEditing(true); }} disabled={isLocked}>
              <Pencil className="h-3 w-3" />
            </Button>
          </div>
          {isAiProcessing && <AiProgress active />}
          {!isAiProcessing && !note.summary && onRetryProcess && (
            <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 p-2.5">
              <div className="mb-2 flex items-start gap-2 text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="text-xs font-medium">AI summary &amp; tags failed</p>
                  <p className="text-[11px] text-destructive/80">The note was saved, but its summary and tags could not be generated.</p>
                </div>
              </div>
              {retryError && (
                <div role="alert" className="mb-2 rounded border border-destructive/40 bg-destructive/10 p-2">
                  <p className="text-[11px] font-medium text-destructive">Last retry failed</p>
                  <p className="mt-0.5 break-words text-[11px] text-destructive/90">{retryError}</p>
                </div>
              )}
              <Button
                variant="secondary"
                size="sm"
                aria-label={isRetrying ? "Retrying AI processing" : retryError ? "Try again" : "Retry AI processing"}
                aria-busy={isRetrying}
                className="w-full gap-2 bg-destructive/10 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-100"
                disabled={isRetrying}
                onClick={async () => {
                  setIsRetrying(true);
                  try { await onRetryProcess(note.id); } finally { setIsRetrying(false); }
                }}
              >
                {isRetrying ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Regenerating summary &amp; tags…
                  </>
                ) : (
                  <>
                    <RotateCw className="h-3.5 w-3.5" />
                    {retryError ? "Try again" : "Retry AI processing"}
                  </>
                )}
              </Button>
            </div>
          )}

          {note.summary && <p className="mb-2 text-sm font-medium text-foreground">{note.summary}</p>}
          <div className="mb-3 text-sm text-muted-foreground prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-headings:my-1 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-pre:p-0 prose-pre:bg-transparent">
            <ReactMarkdown
              components={{
                code({ inline, className, children, ...props }: any) {
                  const match = /language-(\w+)/.exec(className || "");
                  if (inline) {
                    return (
                      <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]" {...props}>
                        {children}
                      </code>
                    );
                  }
                  return (
                    <CodeBlock
                      language={match?.[1]}
                      value={String(children)}
                    />
                  );
                },
                pre({ children }: any) {
                  return <>{children}</>;
                },
              }}
            >
              {note.content}
            </ReactMarkdown>
          </div>
        </>
      )}

      {/* AI-generated questions */}
      {(note as any)._questions && (note as any)._questions.length > 0 && !isEditing && (
        <div className="mb-3 rounded-md border border-primary/20 bg-primary/5 p-2.5">
          <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-primary">
            <HelpCircle className="h-3 w-3" /> Reflective Questions
          </p>
          <ul className="space-y-1">
            {(note as any)._questions.map((q: string, i: number) => (
              <li key={i} className="text-xs text-muted-foreground">• {q}</li>
            ))}
          </ul>
        </div>
      )}

      {!isEditing && (
        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          {(note.tags || []).map((tag) => (
            <span key={tag} className="group/tag flex items-center gap-0.5 rounded-full bg-tag-bg px-2 py-0.5 text-xs text-tag-foreground">
              {tag}
              {isEditingTags && (
                <button onClick={() => handleRemoveTag(tag)} className="ml-0.5 rounded-full hover:text-destructive" disabled={isLocked}>
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </span>
          ))}
          {isEditingTags ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                placeholder="Add tag..."
                className="h-5 w-20 rounded border bg-background px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                autoFocus
                disabled={isLocked}
              />
              <button onClick={() => { setIsEditingTags(false); setTagInput(""); }} className="text-muted-foreground hover:text-foreground" disabled={isLocked}>
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setIsEditingTags(true)}
              className="flex items-center gap-0.5 rounded-full border border-dashed border-muted-foreground/30 px-1.5 py-0.5 text-xs text-muted-foreground opacity-0 transition-opacity hover:border-primary/50 hover:text-primary group-hover:opacity-100"
              disabled={isLocked}
            >
              <Plus className="h-2.5 w-2.5" />
              tag
            </button>
          )}
        </div>
      )}

      {isRetrying && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-lg bg-card/80 backdrop-blur-[1px]">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <p className="text-xs font-medium text-foreground">Regenerating summary &amp; tags…</p>
        </div>
      )}

      <NoteHistoryDialog
        note={note}
        open={showHistory}
        onOpenChange={setShowHistory}
        onRestore={onEdit}
      />
    </div>
  );
}
