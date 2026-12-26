import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, ChefHat, Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import type { Tables } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type RecipeNote = Pick<Tables<"notes">, "id" | "title" | "tags">;

export function RecipesPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [recipes, setRecipes] = useState<RecipeNote[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadRecipes = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("notes")
        .select("id, title, tags")
        .ilike("folder", "Recipes")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      if (currentRequest === requestId.current) setRecipes(data ?? []);
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setRecipes([]);
      setLoadError(error instanceof Error ? error.message : "Could not load your recipe notes.");
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let activeUserId: string | null = null;
    let cancelled = false;

    const applySession = (nextSession: Session | null) => {
      if (cancelled) return;
      setSession(nextSession);
      setAuthLoading(false);
      const nextUserId = nextSession?.user.id ?? null;
      if (!nextUserId) {
        activeUserId = null;
        requestId.current += 1;
        setRecipes([]);
        setLoading(false);
        return;
      }
      if (activeUserId === nextUserId) return;
      activeUserId = nextUserId;
      void loadRecipes();
    };

    supabase.auth.getSession().then(({ data: { session: currentSession } }) => applySession(currentSession));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => applySession(nextSession));

    return () => {
      cancelled = true;
      subscription.unsubscribe();
      requestId.current += 1;
    };
  }, [loadRecipes]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-label="Loading account">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!session) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <ChefHat className="h-10 w-10 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold text-foreground">Your recipes are private</h1>
          <p className="mt-2 text-sm text-muted-foreground">Sign in to see notes filed in Recipes.</p>
        </div>
        <Button asChild variant="outline">
          <Link to="/">Go to sign in</Link>
        </Button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 flex items-center justify-between gap-4 border-b pb-5">
          <div className="flex min-w-0 items-center gap-3">
            <Button asChild variant="ghost" size="icon" title="Back to notes">
              <Link to="/" aria-label="Back to notes"><ArrowLeft className="h-4 w-4" /></Link>
            </Button>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-foreground">Recipes</h1>
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {loading ? "Loading recipes…" : `${recipes.length} saved ${recipes.length === 1 ? "recipe" : "recipes"}`}
              </p>
            </div>
          </div>
          <Button asChild size="sm" className="shrink-0 gap-1.5">
            <Link to="/recipes/new"><Plus className="h-4 w-4" /> Add recipe</Link>
          </Button>
        </header>

        {loading ? (
          <div className="flex justify-center py-20" role="status" aria-label="Loading recipes">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : loadError ? (
          <div className="border-t py-16 text-center">
            <p className="text-sm text-destructive" role="alert">{loadError}</p>
            <Button variant="outline" size="sm" className="mt-4 gap-2" onClick={() => void loadRecipes()}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </Button>
          </div>
        ) : recipes.length === 0 ? (
          <div className="border-t py-16 text-center">
            <ChefHat className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
            <h2 className="font-medium text-foreground">No recipes yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">Notes filed in Recipes will appear here.</p>
            <Button asChild variant="outline" size="sm" className="mt-5">
              <Link to="/recipes/new"><Plus className="mr-1.5 h-3.5 w-3.5" /> Add your first recipe</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {recipes.map((recipe) => (
              <article key={recipe.id} className="rounded-lg border bg-card p-4 sm:p-5">
                <div className="flex items-start justify-between gap-4">
                  <h2 className="min-w-0 break-words text-base font-semibold text-foreground">
                    {recipe.title || "Untitled note"}
                  </h2>
                  <Button asChild variant="outline" size="sm" className="shrink-0 gap-1.5">
                    <Link to="/" search={{ editNote: recipe.id }}>
                      <Pencil className="h-3.5 w-3.5" /> Quick edit
                    </Link>
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
                  {(recipe.tags ?? []).length > 0 ? (recipe.tags ?? []).map((tag) => (
                    <span key={tag} className="rounded-full bg-tag-bg px-2 py-0.5 text-xs text-tag-foreground">{tag}</span>
                  )) : (
                    <span className="text-xs text-muted-foreground">No tags yet</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}