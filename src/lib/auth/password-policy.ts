import { randomInt } from "crypto"

import { normalizePassword } from "@/lib/auth/password"

export const MIN_PASSWORD_LENGTH = 6
export const MAX_PASSWORD_LENGTH = 100

/** Sem caracteres que se confundem ao ditar/digitar: 0 O 1 l I. */
export const TEMPORARY_PASSWORD_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

/** Senhas conhecidas publicamente (ex.: a antiga senha padrão do cadastro). */
const BLOCKED_PASSWORDS = ["player123"]

export function generateTemporaryPassword(length = 10): string {
  let value = ""
  for (let i = 0; i < length; i += 1) {
    value += TEMPORARY_PASSWORD_ALPHABET[randomInt(TEMPORARY_PASSWORD_ALPHABET.length)]
  }
  return value
}

export function isBlockedPassword(value: string): boolean {
  return BLOCKED_PASSWORDS.includes(normalizePassword(value).toLowerCase())
}

export type NewPasswordValidation =
  | { ok: true; value: string }
  | { ok: false; message: string }

/** Valida uma senha nova (já normalizada com trim) antes de gravar. */
export function validateNewPassword(raw: string): NewPasswordValidation {
  const value = normalizePassword(raw)
  if (value.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    }
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `A senha deve ter no máximo ${MAX_PASSWORD_LENGTH} caracteres.`,
    }
  }
  if (isBlockedPassword(value)) {
    return { ok: false, message: "Essa senha não pode ser usada. Escolha outra." }
  }
  return { ok: true, value }
}
