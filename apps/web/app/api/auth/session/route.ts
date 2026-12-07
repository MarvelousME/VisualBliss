import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "../../../../lib/auth";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  return NextResponse.json({ authenticated: true, role: principal.role });
}
