import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { isOwnAvatarUrl } from "@/lib/storage/avatar"
import { getPublicObjectUrl } from "@/lib/storage/s3"
import { avatarUpdateData } from "@/lib/user/avatar-field"

const bodySchema = z.object({
  publicUrl: z.string().url(),
})

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const payload = await request.json().catch(() => null)
  const parsed = bodySchema.safeParse(payload)

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "URL inválida." },
      { status: 400 }
    )
  }

  const userId = Number(session.userId)
  if (!Number.isFinite(userId)) {
    return NextResponse.json(
      { ok: false, message: "Usuário inválido." },
      { status: 400 }
    )
  }

  const baseUrl = process.env.S3_PUBLIC_BASE_URL
  const bucket = process.env.S3_BUCKET
  if (!baseUrl || !bucket) {
    return NextResponse.json(
      { ok: false, message: "Storage não configurado." },
      { status: 500 }
    )
  }

  // Só fotos enviadas pelo próprio usuário (avatars/<id>/...).
  const userPrefixUrl = getPublicObjectUrl({
    baseUrl,
    bucket,
    key: `avatars/${userId}/`,
  })
  if (!isOwnAvatarUrl({ url: parsed.data.publicUrl, userPrefixUrl })) {
    return NextResponse.json(
      { ok: false, message: "Imagem inválida." },
      { status: 400 }
    )
  }

  await db.users.update({
    where: { id: userId },
    data: avatarUpdateData(parsed.data.publicUrl),
  })

  return NextResponse.json({ ok: true })
}
