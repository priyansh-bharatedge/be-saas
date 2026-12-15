import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { Role } from "@prisma/client";
import { canAccessModule } from "@/lib/auth/rbac";
import { isSuperAdminUser, resolveEffectiveLegacyRole } from "@/lib/auth/role-utils";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Static assets and internal next routes
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/public") ||
    pathname.includes(".") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Retrieve token via NextAuth (support both HTTP and HTTPS proxy cookies)
  const cookieNames = [
    "__Secure-authjs.session-token",
    "authjs.session-token",
    "__Secure-next-auth.session-token",
    "next-auth.session-token",
  ];

  const foundCookieName = cookieNames.find((name) => request.cookies.has(name));

  const secret =
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    "bharatedge-enterprise-super-secure-jwt-key-2026-edge-saas";

  let token = null;

  if (foundCookieName) {
    token = await getToken({
      req: request,
      secret,
      cookieName: foundCookieName,
      secureCookie: foundCookieName.startsWith("__Secure-"),
    });
  }

  if (!token) {
    token = await getToken({
      req: request,
      secret,
    });
  }

  if (!token) {
    token = await getToken({
      req: request,
      secret,
      secureCookie: true,
    });
  }

  if (!token) {
    token = await getToken({
      req: request,
      secret,
      secureCookie: false,
    });
  }

  const isAuthenticated = !!token;
  const userRole = (token?.role as Role) || null;

  const isAuthPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/verify-otp") ||
    pathname.startsWith("/forgot-password");

  // First-time password setup gating:
  // If authenticated but isPasswordSet is false, force /set-password
  if (isAuthenticated && token?.isPasswordSet === false) {
    if (pathname !== "/set-password") {
      return NextResponse.redirect(new URL("/set-password", request.url));
    }
    return NextResponse.next();
  }

  // If already set password and visits /set-password, redirect to respective landing page
  if (isAuthenticated && pathname === "/set-password" && token?.isPasswordSet !== false) {
    const isSuperAdmin = isSuperAdminUser({
      role: token?.role as Role,
      systemRole: token?.systemRole as string,
      department: token?.department as string,
    });
    return NextResponse.redirect(new URL(isSuperAdmin ? "/admin" : "/portal", request.url));
  }

  // If not authenticated and tries to visit /set-password without email param, redirect to login
  if (!isAuthenticated && pathname === "/set-password") {
    const hasEmail = request.nextUrl.searchParams.has("email");
    if (!hasEmail) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next();
  }

  // If visiting / and user is logged in, redirect to portal; if not, go to login
  if (pathname === "/") {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL("/portal", request.url));
    } else {
      return NextResponse.redirect(new URL("/login", request.url));
    }
  }

  // If already logged in and visiting login pages, redirect to central dashboard hub
  // (Unless redirected here due to account deactivation — clear stale session cookies instead)
  if (isAuthPage && isAuthenticated) {
    if (pathname === "/login" && request.nextUrl.searchParams.get("error") === "inactive") {
      const res = NextResponse.next();
      for (const name of cookieNames) {
        res.cookies.delete(name);
      }
      return res;
    }
    return NextResponse.redirect(new URL("/portal", request.url));
  }

  // Protected routes: require authentication
  const isProtectedRoute =
    pathname.startsWith("/portal") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/crm") ||
    pathname.startsWith("/hrms") ||
    pathname.startsWith("/support") ||
    pathname.startsWith("/chat");

  if (isProtectedRoute && !isAuthenticated) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Strict Role-Based Access Control (RBAC) Route Guards:
  if (isAuthenticated && token) {
    const effectiveRole = resolveEffectiveLegacyRole(
      token.role as Role,
      token.systemRole as string,
      token.department as string
    );
    const authUser: any = {
      id: token.id,
      role: effectiveRole,
      systemRole: token.systemRole,
      department: token.department,
    };

    if (
      pathname.startsWith("/settings/permissions") &&
      !isSuperAdminUser(authUser)
    ) {
      const portalUrl = new URL("/portal", request.url);
      portalUrl.searchParams.set("denied", "admin");
      return NextResponse.redirect(portalUrl);
    }

    if (pathname.startsWith("/crm") && !canAccessModule(authUser, pathname)) {
      const portalUrl = new URL("/portal", request.url);
      portalUrl.searchParams.set("denied", pathname.startsWith("/crm/operations") ? "operations" : "crm");
      return NextResponse.redirect(portalUrl);
    }

    if (pathname.startsWith("/hrms") && !canAccessModule(authUser, pathname)) {
      const portalUrl = new URL("/portal", request.url);
      portalUrl.searchParams.set("denied", "hrms");
      return NextResponse.redirect(portalUrl);
    }

    if (pathname.startsWith("/support") && !canAccessModule(authUser, pathname)) {
      const portalUrl = new URL("/portal", request.url);
      portalUrl.searchParams.set("denied", "support");
      return NextResponse.redirect(portalUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
