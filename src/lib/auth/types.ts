export type Role = "admin" | "collaborator" | "player" | "member"

export type SessionPayload = {
  userId: string
  name: string
  email: string
  role: Role
  sessionToken: string
  avatarUrl?: string | null
  /** Vem do banco (nunca do JWT): precisa trocar a senha provisória. */
  mustResetPassword?: boolean
}

export const SESSION_COOKIE_NAME = "tcc_session"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 365
