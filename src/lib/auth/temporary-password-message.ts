/** Texto que o admin envia ao jogador (WhatsApp) com a senha provisória. */
export function buildTemporaryPasswordMessage(input: {
  firstName: string
  email: string
  password: string
  appUrl: string
}): string {
  const appUrl = input.appUrl.replace(/\/+$/, "")
  return [
    `Olá, ${input.firstName}! Seu acesso ao ranking:`,
    `E-mail: ${input.email}`,
    `Senha provisória: ${input.password}`,
    "No primeiro acesso você vai criar a sua própria senha.",
    `${appUrl}/login`,
  ].join("\n")
}
