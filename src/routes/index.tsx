import { createFileRoute, redirect } from "@tanstack/react-router";
import { Wizard } from "@/components/rca/Wizard";
import { hydrateFromSupabase } from "@/lib/rca/storage";
import { supabase } from "@/integrations/supabase/client";

hydrateFromSupabase();

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      throw redirect({ to: "/login" });
    }
  },
  head: () => ({
    meta: [
      { title: "RCA Report Builder — Huawei Nigeria" },
      {
        name: "description",
        content:
          "AI-assisted Airtel RNA → RCA report wizard. Upload .xlsb, filter Huawei sites, paste WhatsApp RCA, classify with AI, export formatted Excel.",
      },
      { property: "og:title", content: "RCA Report Builder" },
      {
        property: "og:description",
        content: "Build Huawei Nigeria RCA reports from Airtel RNA Tracker in minutes.",
      },
    ],
  }),
  component: Wizard,
});
