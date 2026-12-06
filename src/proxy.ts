import { NextResponse, type NextRequest } from "next/server"

import { adminRouteRedirect } from "@/lib/admin-routes"
import { verifySession } from "@/lib/auth/jwt"
import { SESSION_COOKIE_NAME } from "@/lib/auth/types"

const publicRoutes = ["/login", "/forgot-password", "/reset-password"]

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (publicRoutes.some((route) => pathname.startsWith(route))) {
    return NextResponse.next()
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value

  if (!token) {
    return NextResponse.redirect(new URL("/login", request.url))
  }

  const session = await verifySession(token)

  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url))
  }

  // Painel do admin (06/12/2026): regras de quem abre cada tela de admin.
  const adminRedirect = adminRouteRedirect(pathname, session.role)
  if (adminRedirect) {
    return NextResponse.redirect(new URL(adminRedirect, request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/ranking/:path*",
    "/regulamento/:path*",
    "/desafios/:path*",
    "/perfil/:path*",
    "/historico/:path*",
    "/admin/:path*",
    "/criar-senha",
  ],
}
