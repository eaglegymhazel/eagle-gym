import { NextRequest, NextResponse } from "next/server";
import { createAuthRouteClient } from "@/lib/server/authRouteClient";
import { getWebAccountRoleForUser, isAdminRole } from "@/lib/server/webAccountRole";
import { generateActiveAccountEmailList } from "@/lib/server/adminContactLists";

export async function GET(request: NextRequest) {
  let authContext: ReturnType<typeof createAuthRouteClient> | undefined;
  try {
    authContext = createAuthRouteClient(request);
    const { data, error } = await authContext.supabase.auth.getUser();
    if (error || !data.user) {
      return authContext.applyCookies(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }
    const role = await getWebAccountRoleForUser({ authUserId: data.user.id });
    if (!isAdminRole(role)) {
      return authContext.applyCookies(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    }
    const audience = request.nextUrl.searchParams.get("audience") ?? "all";
    if (audience !== "all" && audience !== "competition" && audience !== "recreational") {
      return authContext.applyCookies(NextResponse.json({ error: "Invalid email list audience." }, { status: 400 }));
    }
    return authContext.applyCookies(NextResponse.json(await generateActiveAccountEmailList(audience)));
  } catch {
    const response = NextResponse.json(
      { error: "Unable to generate the email list. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
    return authContext ? authContext.applyCookies(response) : response;
  }
}
