/**
 * Auditoria SOMENTE LEITURA das contas, para decidir a implantação das
 * correções de segurança (ver docs/superpowers/specs/2026-12-02-seguranca-design.md).
 *
 * Lista (id · nome · papel) — nunca senha, hash, e-mail ou telefone — das contas:
 *   - com senha legada em texto puro (hash não-bcrypt);
 *   - cuja senha ainda é a antiga senha padrão "player123";
 *   - marcadas para trocar a senha (must_reset_password);
 *   - com o telefone de teste "(11) 99999-0000" gravado pelo Perfil;
 *   - com o apelido de teste "Rodo" (pode ser apelido real: conferir à mão).
 *
 * Uso: npx tsx scripts/audit-passwords.ts
 * A consulta roda numa transação READ ONLY: o banco recusa qualquer escrita.
 * Rodar contra produção só com autorização explícita do responsável.
 */
import "dotenv/config"

import { PrismaClient } from "@prisma/client"

import { isBcryptHash, verifyPassword } from "../src/lib/auth/password"
import { isPlaceholderPhone } from "../src/lib/whatsapp"

type AuditedUser = {
  id: number
  first_name: string
  last_name: string
  role: string
  password_hash: string
  must_reset_password: boolean
  phone: string | null
  nickname: string | null
}

const describeDatabase = () => {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL não definido")
  try {
    return new URL(url).host
  } catch {
    return "(DATABASE_URL inválido)"
  }
}

const label = (user: AuditedUser) =>
  `  ${user.id} · ${`${user.first_name} ${user.last_name}`.trim()} · ${user.role}`

const printCategory = (title: string, users: AuditedUser[]) => {
  console.log(`\n${title}: ${users.length}`)
  for (const user of users) console.log(label(user))
}

async function main() {
  console.log(`Banco: ${describeDatabase()}`)

  const prisma = new PrismaClient()
  try {
    const users = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SET TRANSACTION READ ONLY`
      return tx.users.findMany({
        select: {
          id: true,
          first_name: true,
          last_name: true,
          role: true,
          password_hash: true,
          must_reset_password: true,
          phone: true,
          nickname: true,
        },
        orderBy: { id: "asc" },
      })
    })

    const nonBcrypt = users.filter((user) => !isBcryptHash(user.password_hash))
    const defaultPassword: AuditedUser[] = []
    for (const user of users) {
      if (await verifyPassword("player123", user.password_hash)) {
        defaultPassword.push(user)
      }
    }

    console.log(`Contas analisadas: ${users.length}`)
    printCategory("Senha legada em texto puro (hash não-bcrypt)", nonBcrypt)
    printCategory(
      "Senha ainda é player123 (não vão conseguir entrar após o deploy)",
      defaultPassword
    )
    printCategory(
      "Marcadas para trocar a senha (must_reset_password)",
      users.filter((user) => user.must_reset_password)
    )
    printCategory(
      "Telefone de teste (11) 99999-0000",
      users.filter((user) => isPlaceholderPhone(user.phone))
    )
    printCategory(
      'Apelido "Rodo" (conferir: pode ser real)',
      users.filter((user) => user.nickname?.trim().toLowerCase() === "rodo")
    )
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error("Falha na auditoria:", error instanceof Error ? error.message : error)
  process.exit(1)
})
