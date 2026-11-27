import { createFileRoute } from "@tanstack/react-router";
import { RecipesPage } from "@/components/RecipesPage";

export const Route = createFileRoute("/recipes")({
  component: RecipesPage,
  head: () => ({
    meta: [
      { title: "Recipes — Knowledge Hub" },
      { name: "description", content: "Browse saved recipe notes with their titles and tags." },
      { property: "og:title", content: "Recipes — Knowledge Hub" },
      { property: "og:description", content: "Browse saved recipe notes with their titles and tags." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});