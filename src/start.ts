import { createStart, createMiddleware } from "@tanstack/react-start";
import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const csrfMiddleware = createMiddleware().server(async ({ next, context }) => {
  const ctx = context as { handlerType?: string; request?: Request } | undefined;
  if (ctx?.handlerType === "serverFn") {
    const origin = ctx.request?.headers.get("origin");
    const host = ctx.request?.headers.get("host");
    if (origin && host && new URL(origin).host !== host) {
      return new Response("Forbidden", { status: 403 });
    }
  }
  return next();
});

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [csrfMiddleware, errorMiddleware],
}));
