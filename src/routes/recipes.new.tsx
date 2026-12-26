import { createFileRoute } from "@tanstack/react-router";
import { NewRecipePage } from "@/components/NewRecipePage";

export const Route = createFileRoute("/recipes/new")({
  component: NewRecipePage,
  head: () => ({
    meta: [
      { title: "Add a Recipe — Knowledge Hub" },
      { name: "description", content: "Review AI-generated recipe filing details before saving a recipe to your Recipes collection." },
      { property: "og:title", content: "Add a Recipe — Knowledge Hub" },
      { property: "og:description", content: "Review AI-generated recipe filing details before saving a recipe to your Recipes collection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});