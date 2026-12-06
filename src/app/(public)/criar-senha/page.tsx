import { redirect } from "next/navigation"

import CreatePasswordForm from "@/components/auth/CreatePasswordForm"
import { homePathFor } from "@/lib/admin-routes"
import { getSessionFromCookies } from "@/lib/auth/session"
import { getAppBranding } from "@/lib/branding"

export const dynamic = "force-dynamic"

/** Primeiro acesso com senha provisória: a pessoa cria a própria senha. */
export default async function CreatePasswordPage() {
  const session = await getSessionFromCookies({ allowPendingPasswordReset: true })
  if (!session) {
    redirect("/login")
  }
  if (!session.mustResetPassword) {
    redirect(homePathFor(session.role))
  }

  const branding = await getAppBranding()
  return (
    <CreatePasswordForm
      appName={branding.appName}
      logoUrl={branding.logoUrl}
      homePath={homePathFor(session.role)}
    />
  )
}
