import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });

  if (!token?.uid) {
    if (isApi) return NextResponse.json({ error: "Inte inloggad" }, { status: 401 });
    const login = new URL("/login", request.url);
    login.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(login);
  }

  // Adminytan kräver rollen admin. API:erna kontrollerar dessutom rollen mot databasen.
  if ((pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/admin/")) && token.role !== "admin") {
    if (isApi) return NextResponse.json({ error: "Kräver administratörsbehörighet" }, { status: 403 });
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Allt utom inloggning (sidor och API), SAML-endpoints, källkodslänken, Next-internals och statiska filer
  matcher: [
    "/((?!api/auth|api/saml|api/login-options|api/branding|api/source|login|_next/static|_next/image|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
